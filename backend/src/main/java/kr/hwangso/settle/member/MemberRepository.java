package kr.hwangso.settle.member;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

import java.sql.Date;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public class MemberRepository {

    private static final RowMapper<Member> MAPPER = (rs, i) -> new Member(
            rs.getLong("id"), rs.getInt("member_no"), rs.getString("name"), rs.getString("address"),
            rs.getString("farm_no"), (Integer) rs.getObject("area_pyeong", Integer.class), rs.getString("crop"),
            rs.getString("bank_name"), rs.getString("bank_account"), rs.getString("phone"),
            rs.getString("status"), toLocal(rs.getDate("joined_at")), toLocal(rs.getDate("withdrawn_at")),
            rs.getLong("entry_fee_paid"), rs.getBoolean("transport_applied"), rs.getString("transporter_name"),
            rs.getString("last_fee_month"), rs.getInt("sort_order"),
            (Long) rs.getObject("entry_fee_account_id", Long.class), rs.getBoolean("transporter"), rs.getString("memo"), rs.getString("rrn"));

    private final JdbcClient jdbc;

    public MemberRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    private static LocalDate toLocal(Date d) {
        return d == null ? null : d.toLocalDate();
    }

    public List<Member> findAll(boolean includeWithdrawn) {
        return jdbc.sql("""
                SELECT member.*, (SELECT e.account_id FROM ledger_entry e WHERE e.member_id = member.id AND e.category = '입회비' ORDER BY e.id LIMIT 1) AS entry_fee_account_id
                  FROM member
                 WHERE (:all OR status = 'ACTIVE')
                 ORDER BY sort_order, member_no, id
                """).param("all", includeWithdrawn).query(MAPPER).list();
    }

    public Optional<Member> findById(long id) {
        return jdbc.sql("SELECT member.*, (SELECT e.account_id FROM ledger_entry e WHERE e.member_id = member.id AND e.category = '입회비' ORDER BY e.id LIMIT 1) AS entry_fee_account_id FROM member WHERE id = :id").param("id", id).query(MAPPER).optional();
    }

    public long insert(Member m) {
        var kh = new GeneratedKeyHolder();
        jdbc.sql("""
                INSERT INTO member (member_no, name, address, farm_no, area_pyeong, crop, bank_name, bank_account,
                                    phone, status, joined_at, entry_fee_paid, transport_applied, transporter_name,
                                    last_fee_month, sort_order, transporter, memo, rrn)
                VALUES (:no, :name, :address, :farmNo, :area, :crop, :bankName, :bankAccount,
                        :phone, 'ACTIVE', :joinedAt, :entryFee, :transport, :transporterName, :lastFee, :sort, :isTransporter, :memo, :rrn)
                """)
                .param("memo", m.memo()).param("rrn", m.rrn())
                .param("no", m.memberNo()).param("name", m.name()).param("address", m.address())
                .param("farmNo", m.farmNo()).param("area", m.areaPyeong()).param("crop", m.crop())
                .param("bankName", m.bankName()).param("bankAccount", m.bankAccount()).param("phone", m.phone())
                .param("joinedAt", m.joinedAt()).param("entryFee", m.entryFeePaid())
                .param("transport", m.transportApplied()).param("transporterName", m.transporterName()).param("isTransporter", m.transporter())
                .param("lastFee", m.lastFeeMonth()).param("sort", m.sortOrder())
                .update(kh);
        long id = kh.getKey().longValue();
        history(id, "JOINED", m.joinedAt(), null);
        return id;
    }

    public void update(long id, Member m) {
        int n = jdbc.sql("""
                UPDATE member SET member_no = :no, name = :name, address = :address, farm_no = :farmNo,
                       area_pyeong = :area, crop = :crop, bank_name = :bankName, bank_account = :bankAccount,
                       phone = :phone, joined_at = :joinedAt, entry_fee_paid = :entryFee,
                       transport_applied = :transport, transporter_name = :transporterName, transporter = :isTransporter,
                       last_fee_month = :lastFee, sort_order = :sort, memo = :memo, rrn = :rrn
                 WHERE id = :id
                """)
                .param("memo", m.memo()).param("rrn", m.rrn())
                .param("no", m.memberNo()).param("name", m.name()).param("address", m.address())
                .param("farmNo", m.farmNo()).param("area", m.areaPyeong()).param("crop", m.crop())
                .param("bankName", m.bankName()).param("bankAccount", m.bankAccount()).param("phone", m.phone())
                .param("joinedAt", m.joinedAt()).param("entryFee", m.entryFeePaid())
                .param("transport", m.transportApplied()).param("transporterName", m.transporterName()).param("isTransporter", m.transporter())
                .param("lastFee", m.lastFeeMonth()).param("sort", m.sortOrder()).param("id", id)
                .update();
        if (n == 0) throw new IllegalArgumentException("회원을 찾을 수 없습니다: " + id);
    }

    public void changeStatus(long id, String status, LocalDate at, String reason) {
        jdbc.sql("UPDATE member SET status = :s, withdrawn_at = :w WHERE id = :id")
                .param("s", status.equals("WITHDRAWN") ? "WITHDRAWN" : "ACTIVE")
                .param("w", status.equals("WITHDRAWN") ? at : null)
                .param("id", id).update();
        history(id, status, at, reason);
    }

    /** 탈퇴 회원 번호도 재가입 때 복원되므로 번호 제안은 탈퇴 회원까지 포함해 가장 큰 값 + 1. */
    public int nextMemberNo() {
        return jdbc.sql("SELECT COALESCE(MAX(member_no), 0) + 1 FROM member").query(Integer.class).single();
    }

    public int nextSortOrder() {
        return jdbc.sql("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM member").query(Integer.class).single();
    }

    /** 현재(정상) 회원 중 같은 번호를 쓰는 사람의 이름. excludeId 본인은 제외. */
    public Optional<String> activeNameByNo(int memberNo, long excludeId) {
        return jdbc.sql("SELECT name FROM member WHERE member_no = :no AND status = 'ACTIVE' AND id <> :id LIMIT 1")
                .param("no", memberNo).param("id", excludeId).query(String.class).optional();
    }

    /** 운송 담당으로 표시된 정상 회원의 이름(운송비를 받는 회원 후보). excludeId 본인은 제외 */
    public List<String> transporterNames(long excludeId) {
        return jdbc.sql("SELECT name FROM member WHERE transporter = TRUE AND status = 'ACTIVE' AND id <> :id ORDER BY sort_order, member_no, id")
                .param("id", excludeId).query(String.class).list();
    }

    /** 이 이름을 운송 담당으로 고른 다른 회원 수 */
    public int countUsingTransporter(String name, long excludeId) {
        return jdbc.sql("SELECT COUNT(*) FROM member WHERE transporter_name = :n AND id <> :id").param("n", name).param("id", excludeId).query(Integer.class).single();
    }

    public record History(String status, LocalDate changedAt, String reason) {}

    public List<History> history(long memberId) {
        return jdbc.sql("SELECT status, changed_at, reason FROM member_status_history WHERE member_id = :m ORDER BY changed_at, id")
                .param("m", memberId)
                .query((rs, i) -> new History(rs.getString("status"), toLocal(rs.getDate("changed_at")), rs.getString("reason")))
                .list();
    }

    public void updateLastFeeMonth(long id, String yearMonth) {
        jdbc.sql("UPDATE member SET last_fee_month = :m WHERE id = :id").param("m", yearMonth).param("id", id).update();
    }

    private void history(long memberId, String status, LocalDate at, String reason) {
        jdbc.sql("INSERT INTO member_status_history (member_id, status, changed_at, reason) VALUES (:m, :s, :a, :r)")
                .param("m", memberId).param("s", status).param("a", at).param("r", reason).update();
    }
}
