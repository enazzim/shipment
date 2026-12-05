package kr.hwangso.settle.member;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.List;

/**
 * 회원 명단 엑셀 일괄 등록(v1.6). 미리보기(commit = false)는 아무것도 저장하지 않고 줄별 오류를 보여 준다.
 * 등록(commit = true)은 오류가 없는 줄만 위에서 아래 순서로 등록하며, 입회비는 기본 500,000원을 회원 정보에만 저장(장부 기록 없음),
 * 회비는 feeStartMonth 부터 공제하도록 마지막 공제 월을 그 전달로 둔다.
 */
@Service
public class MemberImportService {

    private final MemberRepository repo;
    private final MemberService members;
    private final JdbcClient jdbc;

    public MemberImportService(MemberRepository repo, MemberService members, JdbcClient jdbc) {
        this.repo = repo;
        this.members = members;
        this.jdbc = jdbc;
    }

    public record RowOut(int rowNo, String name, int memberNo, String joinedAt, boolean transportApplied, String transporterName,
                         boolean transporterFlag, boolean ok, List<String> errors, List<String> warnings, Long id) {}

    public record Result(boolean committed, int total, int okCount, int errorCount, int registered,
                         String defaultJoinedAt, String feeStartMonth, List<RowOut> rows) {}

    @Transactional
    public Result run(byte[] file, LocalDate defaultJoinedAt, String feeStartMonth, boolean commit) {
        LocalDate dj = defaultJoinedAt != null ? defaultJoinedAt : LocalDate.now();
        YearMonth fee;
        try {
            fee = feeStartMonth == null || feeStartMonth.isBlank() ? YearMonth.now() : YearMonth.parse(feeStartMonth.trim());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("회비 시작 달은 2026-12 처럼 적어 주세요");
        }
        List<MemberImport.RawRow> raws;
        try {
            raws = MemberImport.read(new ByteArrayInputStream(file));
        } catch (IOException e) {
            throw new IllegalArgumentException("엑셀 파일을 읽을 수 없습니다. 양식을 내려받아 .xlsx 로 저장해 올려 주세요");
        }
        if (raws.isEmpty()) throw new IllegalArgumentException("올린 파일에 회원 줄이 없습니다. 열 이름 줄 아래에 회원을 적어 주세요");

        var ctx = new MemberImport.Context(
                new HashSet<>(jdbc.sql("SELECT member_no FROM member WHERE status = 'ACTIVE'").query(Integer.class).list()),
                new HashSet<>(jdbc.sql("SELECT name FROM member WHERE status = 'ACTIVE'").query(String.class).list()),
                new LinkedHashSet<>(repo.transporterNames(0)), repo.nextMemberNo(), dj);
        List<MemberImport.Row> rows = MemberImport.validate(raws, ctx);

        Long[] ids = new Long[rows.size()];
        int registered = 0;
        if (commit) {
            String lastFee = fee.minusMonths(1).toString();
            // 1단계: 오류 없는 줄을 순서대로 모두 등록(운송 담당 회원이 먼저 있어야 하므로 운송 이용은 2단계에서 켠다)
            for (int i = 0; i < rows.size(); i++) {
                var r = rows.get(i);
                if (!r.ok()) continue;
                ids[i] = members.register(memberOf(null, r, false, null, lastFee), false);
                registered++;
            }
            for (int i = 0; i < rows.size(); i++) {
                var r = rows.get(i);
                if (ids[i] != null && r.transportApplied()) members.update(ids[i], memberOf(ids[i], r, true, r.transporterName(), lastFee));
            }
        }
        List<RowOut> out = new ArrayList<>();
        int ok = 0;
        for (int i = 0; i < rows.size(); i++) {
            var r = rows.get(i);
            if (r.ok()) ok++;
            out.add(new RowOut(r.rowNo(), r.name(), r.memberNo(), r.joinedAt() == null ? null : r.joinedAt().toString(), r.transportApplied(),
                    r.transporterName(), r.transporterFlag(), r.ok(), r.errors(), r.warnings(), ids[i]));
        }
        return new Result(commit, rows.size(), ok, rows.size() - ok, registered, dj.toString(), fee.toString(), out);
    }

    private static Member memberOf(Long id, MemberImport.Row r, boolean transportApplied, String transporterName, String lastFee) {
        return new Member(id, r.memberNo(), r.name(), r.address(), r.farmNo(), r.areaPyeong(), r.crop(), r.bankName(), r.bankAccount(),
                r.phone(), "ACTIVE", r.joinedAt(), null, MemberRules.ENTRY_FEE_DEFAULT, transportApplied, transporterName, lastFee, 0, null, r.transporterFlag(), r.memo(), r.rrn());
    }
}
