package kr.hwangso.settle.member;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.domain.settlement.MembershipFeePolicy;
import kr.hwangso.settle.master.MasterRepository;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.YearMonth;

@Service
public class MemberService {

    /** 법인통장 장부의 입회비 분류(F10 장부와 같은 이름을 쓴다). */
    static final String ENTRY_FEE_CATEGORY = "입회비";

    private final MemberRepository repo;
    private final MasterRepository master;
    private final JdbcClient jdbc;
    private final AuditLog audit;

    public MemberService(MemberRepository repo, MasterRepository master, JdbcClient jdbc, AuditLog audit) {
        this.repo = repo;
        this.master = master;
        this.jdbc = jdbc;
        this.audit = audit;
    }

    // ───────── 등록·수정 ─────────

    @Transactional
    public long register(Member input) {
        return register(input, true);
    }

    /**
     * 회원 등록. recordLedger 가 false 이면 입회비를 회원 정보에만 저장하고 법인통장 장부에는 기록하지 않는다(엑셀 일괄 등록).
     */
    @Transactional
    public long register(Member input, boolean recordLedger) {
        Member m = MemberRules.normalize(input);
        ensureNumberFree(m.memberNo(), 0);
        m = resolveTransporter(m, 0);
        if (m.sortOrder() <= 0) m = withSortOrder(m, repo.nextSortOrder());
        long id = repo.insert(m);
        if (recordLedger) syncEntryFee(id, m.name(), m.joinedAt(), m.entryFeePaid(), m.entryFeeAccountId());
        return id;
    }

    @Transactional
    public void update(long id, Member input) {
        Member old = repo.findById(id).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + id));
        Member m = MemberRules.normalize(input);
        // 목록에서 받은 가려진 값(앞 8글자 + ******)을 그대로 다시 보낸 것이면 저장된 값을 유지한다. 그 밖에는 입력한 그대로 저장한다
        if (old.rrn() != null && MemberRules.isMasked(m.rrn()) && m.rrn().equals(MemberRules.mask(old.rrn()))) m = m.withRrn(old.rrn());
        // 정상 회원일 때만 번호 중복을 검사한다(탈퇴 회원 번호는 재가입 때 검사).
        if ("ACTIVE".equals(old.status())) ensureNumberFree(m.memberNo(), id);
        m = resolveTransporter(m, id);
        if (old.transporter() && !m.transporter() && repo.countUsingTransporter(old.name(), id) > 0) {
            throw new IllegalArgumentException("%s 님을 운송 담당으로 쓰는 회원이 있어 운송 담당을 뺄 수 없습니다. 먼저 그 회원의 운송 담당을 바꿔 주세요".formatted(old.name()));
        }
        if (m.sortOrder() <= 0) m = withSortOrder(m, old.sortOrder());
        repo.update(id, m);
        if (old.transporter() && !old.name().equals(m.name())) {   // 운송 담당 회원의 이름이 바뀌면 그 이름을 쓰는 곳도 함께 바꾼다
            jdbc.sql("UPDATE member SET transporter_name = :n WHERE transporter_name = :o").param("n", m.name()).param("o", old.name()).update();
            jdbc.sql("UPDATE transport_payment SET transporter_name = :n WHERE transporter_name = :o").param("n", m.name()).param("o", old.name()).update();
        }
        // 장부 줄이 이미 있으면 맞춰 주고(금액·이름), 처음 입회비를 내는 경우(0원 → 금액)에는 새로 기록한다.
        // 입회비가 회원 정보에만 있는 회원(엑셀 일괄 등록)은 다른 정보를 고쳐도 장부에 줄이 생기지 않는다.
        if (hasEntryFeeLedger(id) || (old.entryFeePaid() <= 0 && m.entryFeePaid() > 0)) {
            syncEntryFee(id, m.name(), m.joinedAt(), m.entryFeePaid(), m.entryFeeAccountId());
        }
    }

    private boolean hasEntryFeeLedger(long memberId) {
        return jdbc.sql("SELECT COUNT(*) FROM ledger_entry WHERE member_id = :m AND category = :c")
                .param("m", memberId).param("c", ENTRY_FEE_CATEGORY).query(Long.class).single() > 0;
    }

    /** 운송비는 운송 담당 회원이 받는다. 운송 이용 회원은 담당 회원 중에서 고르고, 담당이 한 명뿐이면 비워도 그 회원으로 정한다. */
    private Member resolveTransporter(Member m, long selfId) {
        if (!m.transportApplied()) return m;
        var names = new java.util.ArrayList<>(repo.transporterNames(selfId));
        if (m.transporter()) names.add(m.name());
        String chosen = m.transporterName();
        if (chosen == null) {
            if (names.isEmpty()) throw new IllegalArgumentException("운송 담당 회원이 없습니다. 운송을 맡는 회원의 '운송 담당'을 먼저 표시해 주세요");
            if (names.size() > 1) throw new IllegalArgumentException("운송 담당 회원을 골라 주세요");
            chosen = names.get(0);
        } else if (!names.contains(chosen)) {
            throw new IllegalArgumentException("%s 님은 운송 담당 회원이 아닙니다. 운송을 맡는 회원의 '운송 담당'을 먼저 표시해 주세요".formatted(chosen));
        }
        return new Member(m.id(), m.memberNo(), m.name(), m.address(), m.farmNo(), m.areaPyeong(), m.crop(), m.bankName(), m.bankAccount(),
                m.phone(), m.status(), m.joinedAt(), m.withdrawnAt(), m.entryFeePaid(), true, chosen, m.lastFeeMonth(), m.sortOrder(), m.entryFeeAccountId(), m.transporter(), m.memo(), m.rrn());
    }

    /** 회원 순서를 한 칸 옮긴다. 화면에 보이는 회원(탈퇴 숨김이면 정상 회원만) 사이에서 이웃과 자리를 바꾸고, 전체 순번을 1부터 다시 매긴다. */
    @Transactional
    public void move(long id, String dir, boolean includeWithdrawn) {
        if (!"up".equals(dir) && !"down".equals(dir)) throw new IllegalArgumentException("방향은 up 또는 down 이어야 합니다");
        var full = new java.util.ArrayList<>(jdbc.sql("SELECT id, status = 'ACTIVE' FROM member ORDER BY sort_order, member_no, id")
                .query((rs, n) -> new Object[]{rs.getLong(1), rs.getBoolean(2)}).list());
        int at = -1;
        var visible = new java.util.ArrayList<Integer>();
        for (int i = 0; i < full.size(); i++) {
            if (includeWithdrawn || (Boolean) full.get(i)[1]) visible.add(i);
            if ((Long) full.get(i)[0] == id) at = i;
        }
        if (at < 0) throw new IllegalArgumentException("회원을 찾을 수 없습니다: " + id);
        int vi = visible.indexOf(at);
        if (vi >= 0) {
            int vj = "up".equals(dir) ? vi - 1 : vi + 1;
            if (vj >= 0 && vj < visible.size()) java.util.Collections.swap(full, visible.get(vi), visible.get(vj));
        }
        for (int k = 0; k < full.size(); k++) {
            jdbc.sql("UPDATE member SET sort_order = :s WHERE id = :id").param("s", k + 1).param("id", (Long) full.get(k)[0]).update();
        }
    }

    /** 주민등록번호 전체 보기(회원 수정 화면의 '전체 보기'). 누가 언제 봤는지 변경 이력에 남긴다 */
    public String viewRrn(long id) {
        Member m = repo.findById(id).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + id));
        audit.record("MEMBER", id, "RRN_VIEW", null, null);
        return m.rrn();
    }

    private void ensureNumberFree(int memberNo, long excludeId) {
        repo.activeNameByNo(memberNo, excludeId).ifPresent(name -> {
            throw new IllegalArgumentException("회원번호 %d번은 이미 %s 님이 쓰고 있습니다".formatted(memberNo, name));
        });
    }

    private static Member withSortOrder(Member m, int sortOrder) {
        return new Member(m.id(), m.memberNo(), m.name(), m.address(), m.farmNo(), m.areaPyeong(), m.crop(),
                m.bankName(), m.bankAccount(), m.phone(), m.status(), m.joinedAt(), m.withdrawnAt(),
                m.entryFeePaid(), m.transportApplied(), m.transporterName(), m.lastFeeMonth(), sortOrder, m.entryFeeAccountId(), m.transporter(), m.memo(), m.rrn());
    }

    /** 입회비로 고를 수 있는 통장: 사용 중이어야 한다(이미 그 통장에 있는 기록을 고치는 경우는 허용). */
    private long entryFeeAccount(Long wanted, Long current) {
        if (wanted == null) {
            if (current != null) return current;   // 비우면 기존 통장 유지
            return jdbc.sql("SELECT id FROM bank_account WHERE is_default = TRUE ORDER BY id LIMIT 1").query(Long.class).single();
        }
        var row = jdbc.sql("SELECT name, active FROM bank_account WHERE id = :i").param("i", wanted)
                .query((rs, n) -> new Object[]{rs.getString(1), rs.getBoolean(2)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("통장을 찾을 수 없습니다: " + wanted));
        if (!(Boolean) row[1] && !wanted.equals(current)) throw new IllegalArgumentException("사용 중지된 통장입니다: " + row[0]);
        return wanted;
    }

    /** 입회비 납부액을 장부(수입)에 한 줄로 맞춘다(통장을 고르지 않으면 기본 통장). 0원이면 장부 줄을 지운다. */
    private void syncEntryFee(long memberId, String name, LocalDate date, long amount, Long accountId) {
        var existing = jdbc.sql("SELECT id FROM ledger_entry WHERE member_id = :m AND category = :c ORDER BY id LIMIT 1")
                .param("m", memberId).param("c", ENTRY_FEE_CATEGORY).query(Long.class).optional();
        Long currentAccount = existing.isEmpty() ? null : jdbc.sql("SELECT account_id FROM ledger_entry WHERE id = :i").param("i", existing.get()).query(Long.class).single();
        if (amount <= 0) {
            existing.ifPresent(lid -> jdbc.sql("DELETE FROM ledger_entry WHERE id = :id").param("id", lid).update());
            return;
        }
        if (existing.isPresent()) {
            jdbc.sql("UPDATE ledger_entry SET amount = :a, memo = :memo, account_id = :acc WHERE id = :id")
                    .param("acc", entryFeeAccount(accountId, currentAccount)).param("a", amount).param("memo", "입회비 - " + name).param("id", existing.get()).update();
        } else {
            jdbc.sql("""
                    INSERT INTO ledger_entry (entry_date, direction, category, amount, member_id, memo, account_id)
                    VALUES (:d, 'IN', :c, :a, :m, :memo, :acc)
                    """)
                    .param("d", date).param("c", ENTRY_FEE_CATEGORY).param("a", amount)
                    .param("m", memberId).param("memo", "입회비 - " + name).param("acc", entryFeeAccount(accountId, null)).update();
        }
    }

    // ───────── 탈퇴·재가입 ─────────

    /** 탈퇴 전 확인: 미수 인큐 대금, 미차감 이월, 미정산 선별, 미차감 회비 */
    public record WithdrawCheck(long unpaidIncu, long pendingCarryOver, long openReceipts,
                                long unpaidFeeMonths, long unpaidFeeAmount) {
        public boolean clean() {
            return unpaidIncu == 0 && pendingCarryOver == 0 && openReceipts == 0 && unpaidFeeMonths == 0;
        }
    }

    public WithdrawCheck withdrawCheck(long memberId, LocalDate at) {
        Member member = repo.findById(memberId)
                .orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + memberId));
        // 인큐 미수 = 출고 금액 − 지금까지 정산에서 공제한 금액(직접 납부 표시한 출고분은 제외)
        long incu = jdbc.sql("""
                SELECT COALESCE(SUM(t.rem), 0)
                  FROM (SELECT CASE WHEN x.settlement_id IS NOT NULL THEN 0
                                    ELSE x.amount - COALESCE((SELECT SUM(d.amount) FROM incu_deduction d
                                          JOIN settlement s ON s.id = d.settlement_id WHERE d.issue_id = x.id AND s.status = 'CONFIRMED'), 0) END AS rem
                          FROM material_issue x
                         WHERE x.member_id = :m AND x.paid_direct = FALSE) t
                 WHERE t.rem > 0
                """).param("m", memberId).query(Long.class).single();
        long carry = jdbc.sql("""
                SELECT COALESCE(SUM(amount),0) FROM carry_over WHERE member_id = :m AND applied_settlement_id IS NULL
                """).param("m", memberId).query(Long.class).single();
        long open = jdbc.sql("SELECT COUNT(*) FROM receipt WHERE member_id = :m AND status = 'OPEN'")
                .param("m", memberId).query(Long.class).single();

        // 정산 때와 같은 규칙: 마지막 공제 월(없으면 가입 월의 전달) 이후 ~ 기준 월까지
        YearMonth last = member.lastFeeMonth() != null
                ? YearMonth.parse(member.lastFeeMonth())
                : YearMonth.from(member.joinedAt()).minusMonths(1);
        long fee = master.membershipFee(at);
        long months = new MembershipFeePolicy(fee).unpaidMonths(last, YearMonth.from(at));
        return new WithdrawCheck(incu, carry, open, months, months * fee);
    }

    @Transactional
    public void withdraw(long memberId, LocalDate at, String reason, boolean force) {
        Member m = repo.findById(memberId).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + memberId));
        if (!"ACTIVE".equals(m.status())) throw new IllegalStateException("이미 탈퇴한 회원입니다");
        if (at.isBefore(m.joinedAt())) throw new IllegalArgumentException("탈퇴일이 가입일보다 앞섭니다");
        WithdrawCheck c = withdrawCheck(memberId, at);
        if (!c.clean() && !force) {
            throw new IllegalStateException(
                    "정리되지 않은 항목이 있습니다. 인큐 미수 %,d원, 이월 %,d원, 미정산 선별 %d건, 미차감 회비 %d개월(%,d원)"
                            .formatted(c.unpaidIncu(), c.pendingCarryOver(), c.openReceipts(),
                                    c.unpaidFeeMonths(), c.unpaidFeeAmount()));
        }
        repo.changeStatus(memberId, "WITHDRAWN", at, reason);
    }

    /**
     * 재가입: 예전 회원번호·자료를 그대로 살린다.
     * 탈퇴해 있던 기간의 회비는 받지 않도록, 회비 공제 기준 월을 재가입 월의 전달로 올린다.
     */
    @Transactional
    public void rejoin(long memberId, LocalDate at, String reason) {
        Member m = repo.findById(memberId).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + memberId));
        if (!"WITHDRAWN".equals(m.status())) throw new IllegalStateException("탈퇴한 회원만 재가입할 수 있습니다");
        if (m.withdrawnAt() != null && at.isBefore(m.withdrawnAt())) {
            throw new IllegalArgumentException("재가입일이 탈퇴일보다 앞섭니다");
        }
        repo.activeNameByNo(m.memberNo(), memberId).ifPresent(name -> {
            throw new IllegalStateException(
                    "예전 회원번호 %d번을 지금 %s 님이 쓰고 있어 재가입할 수 없습니다. 번호를 정리한 뒤 다시 시도해 주세요"
                            .formatted(m.memberNo(), name));
        });
        repo.changeStatus(memberId, "REJOINED", at, reason);

        YearMonth start = YearMonth.from(at).minusMonths(1);
        YearMonth last = m.lastFeeMonth() != null ? YearMonth.parse(m.lastFeeMonth()) : null;
        if (last == null || last.isBefore(start)) repo.updateLastFeeMonth(memberId, start.toString());
    }
}
