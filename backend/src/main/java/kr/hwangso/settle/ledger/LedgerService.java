package kr.hwangso.settle.ledger;

import kr.hwangso.settle.common.AuditLog;
import kr.hwangso.settle.master.MasterRepository;
import kr.hwangso.settle.report.ReportRules;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * F10 간단 장부: 법인통장 수입·지출, 선별 인력 월급(말일 지급), 운송비 월말 지급, 회계연도 항목별 요약.
 * 월급·운송비 지급은 지출 기록(ledger_entry)을 함께 만들고, 지급을 취소하면 같이 지운다. 금액이 바뀌는 입력은 audit_log 에 남긴다.
 */
@Service
public class LedgerService {

    private static final LocalDate FAR = LocalDate.of(9999, 12, 31);

    private final JdbcClient jdbc;
    private final MasterRepository master;
    private final AuditLog audit;

    public LedgerService(JdbcClient jdbc, MasterRepository master, AuditLog audit) {
        this.jdbc = jdbc;
        this.master = master;
        this.audit = audit;
    }

    // ───────────────────────── 입출금 기록 ─────────────────────────

    public record Entry(long id, LocalDate entryDate, String direction, String category, long amount, Long memberId, String memberName,
                        String memo, String receiptFile, boolean auto, long accountId, String accountName) {}

    /** accountId 를 비우면 기본 통장 */
    public record EntryInput(LocalDate entryDate, String direction, String category, Long amount, Long memberId, String memo, String receiptFile, Long accountId) {
        public EntryInput(LocalDate entryDate, String direction, String category, Long amount, Long memberId, String memo, String receiptFile) {
            this(entryDate, direction, category, amount, memberId, memo, receiptFile, null);
        }
    }

    public record EntryList(LocalDate from, LocalDate to, List<Entry> rows, long totalIn, long totalOut, Long accountId, String accountName) {}

    /** 월급·운송비 지급에서 만든 기록이면 auto = true(여기서는 고치거나 지울 수 없다) */
    public EntryList entries(LocalDate from, LocalDate to, String direction, String category, Long accountId) {
        ReportRules.checkPeriod(from, to);
        String dir = direction == null || direction.isBlank() ? null : LedgerRules.checkDirection(direction);
        String cat = category == null || category.isBlank() ? null : category.strip();
        Account filter = accountId == null ? null : account(accountId);
        List<Entry> rows = jdbc.sql("""
                SELECT e.id, e.entry_date, e.direction, e.category, e.amount, e.member_id, m.name, e.memo, e.receipt_file,
                       EXISTS (SELECT 1 FROM wage_payment w WHERE w.ledger_id = e.id) OR EXISTS (SELECT 1 FROM transport_payment t WHERE t.ledger_id = e.id),
                       e.account_id, a.name
                  FROM ledger_entry e LEFT JOIN member m ON m.id = e.member_id JOIN bank_account a ON a.id = e.account_id
                 WHERE e.entry_date BETWEEN :f AND :t AND (:d IS NULL OR e.direction = :d) AND (:c IS NULL OR e.category = :c)
                   AND (:a IS NULL OR e.account_id = :a)
                 ORDER BY e.entry_date DESC, e.id DESC
                """).param("f", from).param("t", to).param("d", dir).param("c", cat).param("a", accountId)
                .query((rs, n) -> new Entry(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getString(3), rs.getString(4), rs.getLong(5),
                        rs.getObject(6) == null ? null : rs.getLong(6), rs.getString(7), rs.getString(8), rs.getString(9), rs.getBoolean(10), rs.getLong(11), rs.getString(12))).list();
        return new EntryList(from, to, rows, rows.stream().filter(r -> "IN".equals(r.direction())).mapToLong(Entry::amount).sum(),
                rows.stream().filter(r -> "OUT".equals(r.direction())).mapToLong(Entry::amount).sum(),
                filter == null ? null : filter.id(), filter == null ? null : filter.name());
    }

    private record Clean(LocalDate date, String direction, String category, long amount, Long memberId, String memo, String receipt, long accountId) {}

    private Clean clean(EntryInput in, LocalDate today, Long keepAccountId) {
        if (in == null) throw new IllegalArgumentException("입력 내용이 없습니다");
        String dir = LedgerRules.checkDirection(in.direction());
        if (in.memberId() != null && jdbc.sql("SELECT COUNT(*) FROM member WHERE id = :m").param("m", in.memberId()).query(Long.class).single() == 0)
            throw new IllegalArgumentException("회원을 찾을 수 없습니다: " + in.memberId());
        return new Clean(LedgerRules.checkDate(in.entryDate(), today, "날짜"), dir, LedgerRules.checkCategory(in.category()),
                LedgerRules.checkAmount(in.amount(), "금액"), in.memberId(), LedgerRules.checkMemo(in.memo(), 200), LedgerRules.checkMemo(in.receiptFile(), 260),
                usableAccount(in.accountId(), keepAccountId));
    }

    /** 입력한 통장(비우면 기본 통장). 사용 중지한 통장에는 새로 기록할 수 없다(원래 그 통장의 기록을 고치는 경우는 허용). */
    private long usableAccount(Long accountId, Long keepAccountId) {
        if (accountId == null) return defaultAccount().id();
        Account a = account(accountId);
        if (!a.active() && !accountId.equals(keepAccountId)) throw new IllegalArgumentException("사용 중지된 통장입니다: " + a.name());
        return a.id();
    }

    private static Map<String, Object> map(Clean c) {
        var m = new LinkedHashMap<String, Object>();
        m.put("entryDate", c.date()); m.put("direction", c.direction()); m.put("category", c.category()); m.put("amount", c.amount());
        m.put("memberId", c.memberId()); m.put("memo", c.memo()); m.put("accountId", c.accountId());
        return m;
    }

    @Transactional
    public long addEntry(EntryInput in, LocalDate today) {
        var c = clean(in, today, null);
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO ledger_entry (entry_date, direction, category, amount, member_id, memo, receipt_file, account_id) VALUES (:d, :dir, :c, :a, :m, :memo, :r, :acc)")
                .param("d", c.date()).param("dir", c.direction()).param("c", c.category()).param("a", c.amount())
                .param("m", c.memberId()).param("memo", c.memo()).param("r", c.receipt()).param("acc", c.accountId()).update(kh);
        long id = kh.getKey().longValue();
        audit.record("LEDGER", id, "CREATE", null, map(c));
        return id;
    }

    private Entry entry(long id) {
        return jdbc.sql("""
                SELECT e.id, e.entry_date, e.direction, e.category, e.amount, e.member_id, m.name, e.memo, e.receipt_file,
                       EXISTS (SELECT 1 FROM wage_payment w WHERE w.ledger_id = e.id) OR EXISTS (SELECT 1 FROM transport_payment t WHERE t.ledger_id = e.id),
                       e.account_id, a.name
                  FROM ledger_entry e LEFT JOIN member m ON m.id = e.member_id JOIN bank_account a ON a.id = e.account_id WHERE e.id = :i
                """).param("i", id).query((rs, n) -> new Entry(rs.getLong(1), rs.getDate(2).toLocalDate(), rs.getString(3), rs.getString(4), rs.getLong(5),
                        rs.getObject(6) == null ? null : rs.getLong(6), rs.getString(7), rs.getString(8), rs.getString(9), rs.getBoolean(10), rs.getLong(11), rs.getString(12))).optional()
                .orElseThrow(() -> new IllegalArgumentException("기록을 찾을 수 없습니다: " + id));
    }

    @Transactional
    public void updateEntry(long id, EntryInput in, LocalDate today) {
        var old = entry(id);
        if (old.auto()) throw new IllegalArgumentException("월급·운송비 지급에서 만든 기록은 해당 화면에서 지급을 취소한 뒤 다시 기록해 주세요");
        var c = clean(in, today, old.accountId());
        jdbc.sql("UPDATE ledger_entry SET entry_date=:d, direction=:dir, category=:c, amount=:a, member_id=:m, memo=:memo, receipt_file=:r, account_id=:acc WHERE id=:i")
                .param("d", c.date()).param("dir", c.direction()).param("c", c.category()).param("a", c.amount())
                .param("m", c.memberId()).param("memo", c.memo()).param("r", c.receipt()).param("acc", c.accountId()).param("i", id).update();
        audit.record("LEDGER", id, "UPDATE", map(new Clean(old.entryDate(), old.direction(), old.category(), old.amount(), old.memberId(), old.memo(), null, old.accountId())), map(c));
    }

    @Transactional
    public void deleteEntry(long id) {
        var old = entry(id);
        if (old.auto()) throw new IllegalArgumentException("월급·운송비 지급에서 만든 기록은 해당 화면에서 지급을 취소해 주세요");
        jdbc.sql("DELETE FROM ledger_entry WHERE id = :i").param("i", id).update();
        audit.record("LEDGER", id, "DELETE", map(new Clean(old.entryDate(), old.direction(), old.category(), old.amount(), old.memberId(), old.memo(), null, old.accountId())), null);
    }

    private long autoEntry(LocalDate date, String category, long amount, String memo, Long accountId) {
        long acc = usableAccount(accountId, null);
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO ledger_entry (entry_date, direction, category, amount, memo, account_id) VALUES (:d, 'OUT', :c, :a, :m, :acc)")
                .param("d", date).param("c", category).param("a", amount).param("m", memo).param("acc", acc).update(kh);
        return kh.getKey().longValue();
    }

    // ───────────────────────── 통장 ─────────────────────────

    public record Account(long id, String name, String kind, String bankName, String accountNo, boolean isDefault, boolean active) {}

    public record AccountInput(String name, String kind, String bankName, String accountNo, Boolean active) {}

    private static final String ACCOUNT_COLS = "id, name, kind, bank_name, account_no, is_default, active";

    private static Account accountOf(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new Account(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getBoolean(6), rs.getBoolean(7));
    }

    public List<Account> accounts() {
        return jdbc.sql("SELECT " + ACCOUNT_COLS + " FROM bank_account ORDER BY active DESC, sort_order, id").query((rs, n) -> accountOf(rs)).list();
    }

    private Account account(long id) {
        return jdbc.sql("SELECT " + ACCOUNT_COLS + " FROM bank_account WHERE id = :i").param("i", id).query((rs, n) -> accountOf(rs)).optional()
                .orElseThrow(() -> new IllegalArgumentException("통장을 찾을 수 없습니다: " + id));
    }

    /** 월급·운송비·입회비 같은 자동 기록이 들어가는 통장 */
    public Account defaultAccount() {
        return jdbc.sql("SELECT " + ACCOUNT_COLS + " FROM bank_account WHERE is_default = TRUE ORDER BY id LIMIT 1").query((rs, n) -> accountOf(rs)).optional()
                .orElseThrow(() -> new IllegalStateException("기본 통장이 없습니다"));
    }

    private void checkAccountNameFree(String name, Long exceptId) {
        long n = jdbc.sql("SELECT COUNT(*) FROM bank_account WHERE name = :n AND (:x IS NULL OR id <> :x)").param("n", name).param("x", exceptId).query(Long.class).single();
        if (n > 0) throw new IllegalArgumentException("같은 이름의 통장이 이미 있습니다: " + name);
    }

    @Transactional
    public long addAccount(AccountInput in) {
        if (in == null) throw new IllegalArgumentException("입력 내용이 없습니다");
        String name = LedgerRules.checkAccountName(in.name()), kind = LedgerRules.checkAccountKind(in.kind());
        String bank = LedgerRules.checkMemo(in.bankName(), 30), no = LedgerRules.checkMemo(in.accountNo(), 40);
        checkAccountNameFree(name, null);
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO bank_account (name, kind, bank_name, account_no, active, sort_order) VALUES (:n, :k, :b, :a, :act, (SELECT COALESCE(MAX(x.sort_order), 0) + 1 FROM bank_account x))")
                .param("n", name).param("k", kind).param("b", bank).param("a", no).param("act", in.active() == null || in.active()).update(kh);
        long id = kh.getKey().longValue();
        audit.record("BANK_ACCOUNT", id, "CREATE", null, Map.of("name", name, "kind", kind));
        return id;
    }

    @Transactional
    public void updateAccount(long id, AccountInput in) {
        Account old = account(id);
        if (in == null) throw new IllegalArgumentException("입력 내용이 없습니다");
        String name = LedgerRules.checkAccountName(in.name()), kind = LedgerRules.checkAccountKind(in.kind());
        String bank = LedgerRules.checkMemo(in.bankName(), 30), no = LedgerRules.checkMemo(in.accountNo(), 40);
        boolean active = in.active() == null || in.active();
        if (old.isDefault() && !active) throw new IllegalArgumentException("기본 통장은 사용 중지할 수 없습니다");
        checkAccountNameFree(name, id);
        jdbc.sql("UPDATE bank_account SET name=:n, kind=:k, bank_name=:b, account_no=:a, active=:act WHERE id=:i")
                .param("n", name).param("k", kind).param("b", bank).param("a", no).param("act", active).param("i", id).update();
        audit.record("BANK_ACCOUNT", id, "UPDATE", Map.of("name", old.name(), "kind", old.kind(), "active", old.active()), Map.of("name", name, "kind", kind, "active", active));
    }

    // ───────────────────────── 선별 인력 월급 ─────────────────────────

    public record Worker(long id, String name, long monthlySalary, boolean active) {}

    public record WorkerInput(String name, Long monthlySalary, Boolean active) {}

    public List<Worker> workers() {
        return jdbc.sql("SELECT id, name, monthly_salary, active FROM worker ORDER BY active DESC, id")
                .query((rs, n) -> new Worker(rs.getLong(1), rs.getString(2), rs.getLong(3), rs.getBoolean(4))).list();
    }

    @Transactional
    public long addWorker(WorkerInput in) {
        String name = LedgerRules.checkWorkerName(in == null ? null : in.name());
        long salary = LedgerRules.checkAmount(in.monthlySalary(), "월급");
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO worker (name, monthly_salary, active) VALUES (:n, :s, :a)").param("n", name).param("s", salary)
                .param("a", in.active() == null || in.active()).update(kh);
        long id = kh.getKey().longValue();
        audit.record("WORKER", id, "CREATE", null, Map.of("name", name, "monthlySalary", salary));
        return id;
    }

    @Transactional
    public void updateWorker(long id, WorkerInput in) {
        var old = workers().stream().filter(w -> w.id() == id).findFirst().orElseThrow(() -> new IllegalArgumentException("선별 인력을 찾을 수 없습니다: " + id));
        String name = LedgerRules.checkWorkerName(in == null ? null : in.name());
        long salary = LedgerRules.checkAmount(in.monthlySalary(), "월급");
        boolean active = in.active() == null || in.active();
        jdbc.sql("UPDATE worker SET name=:n, monthly_salary=:s, active=:a WHERE id=:i").param("n", name).param("s", salary).param("a", active).param("i", id).update();
        audit.record("WORKER", id, "UPDATE", Map.of("name", old.name(), "monthlySalary", old.monthlySalary(), "active", old.active()),
                Map.of("name", name, "monthlySalary", salary, "active", active));
    }

    public record WagePay(long id, long amount, LocalDate paidAt) {}

    public record WageRow(long workerId, String name, boolean active, long monthlySalary, WagePay payment) {}

    public record WageMonth(String month, LocalDate defaultPayDate, List<WageRow> rows, long paidTotal, long dueTotal) {}

    /** 그 달 월급 현황: 사용 중인 인력 + 그 달에 지급 기록이 있는 인력 */
    public WageMonth wages(String monthText) {
        YearMonth month = LedgerRules.checkMonth(monthText);
        Map<Long, WagePay> paid = new HashMap<>();
        jdbc.sql("SELECT worker_id, id, amount, paid_at FROM wage_payment WHERE pay_month = :m").param("m", month.toString())
                .query((rs, n) -> { paid.put(rs.getLong(1), new WagePay(rs.getLong(2), rs.getLong(3), rs.getDate(4).toLocalDate())); return 0; }).list();
        List<WageRow> rows = workers().stream().filter(w -> w.active() || paid.containsKey(w.id()))
                .map(w -> new WageRow(w.id(), w.name(), w.active(), w.monthlySalary(), paid.get(w.id()))).toList();
        return new WageMonth(month.toString(), LedgerRules.endOfMonth(month), rows,
                rows.stream().filter(r -> r.payment() != null).mapToLong(r -> r.payment().amount()).sum(),
                rows.stream().filter(r -> r.payment() == null && r.active()).mapToLong(WageRow::monthlySalary).sum());
    }

    /** accountId 를 비우면 기본 통장에서 나간 것으로 기록 */
    public record WagePayInput(String month, Long workerId, Long amount, LocalDate paidAt, Long accountId) {
        public WagePayInput(String month, Long workerId, Long amount, LocalDate paidAt) { this(month, workerId, amount, paidAt, null); }
    }

    /** 월급 지급 기록. 금액을 비우면 월급, 지급일을 비우면 그 달 말일. 법인통장 지출(인건비)도 함께 기록된다. */
    @Transactional
    public long payWage(WagePayInput in, LocalDate today) {
        if (in == null || in.workerId() == null) throw new IllegalArgumentException("선별 인력을 선택해 주세요");
        YearMonth month = LedgerRules.checkMonth(in.month());
        var w = workers().stream().filter(x -> x.id() == in.workerId()).findFirst().orElseThrow(() -> new IllegalArgumentException("선별 인력을 찾을 수 없습니다: " + in.workerId()));
        if (!w.active()) throw new IllegalArgumentException("사용 중지된 선별 인력입니다: " + w.name());
        if (jdbc.sql("SELECT COUNT(*) FROM wage_payment WHERE worker_id = :w AND pay_month = :m").param("w", w.id()).param("m", month.toString()).query(Long.class).single() > 0)
            throw new IllegalArgumentException("%s 님의 %s 월급은 이미 지급 기록이 있습니다".formatted(w.name(), month));
        long amount = LedgerRules.checkAmount(in.amount() != null ? in.amount() : w.monthlySalary(), "월급 지급액");
        LocalDate paidAt = LedgerRules.checkDate(in.paidAt() != null ? in.paidAt() : LedgerRules.endOfMonth(month), today, "지급일");
        long ledger = autoEntry(paidAt, LedgerRules.WAGE, amount, "%s %s 월급".formatted(w.name(), month), in.accountId());
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO wage_payment (worker_id, pay_month, amount, paid_at, ledger_id) VALUES (:w, :m, :a, :p, :l)")
                .param("w", w.id()).param("m", month.toString()).param("a", amount).param("p", paidAt).param("l", ledger).update(kh);
        long id = kh.getKey().longValue();
        audit.record("WAGE_PAYMENT", id, "CREATE", null, Map.of("workerId", w.id(), "month", month.toString(), "amount", amount, "paidAt", paidAt));
        return id;
    }

    @Transactional
    public void cancelWage(long id) {
        var row = jdbc.sql("SELECT worker_id, pay_month, amount, ledger_id FROM wage_payment WHERE id = :i").param("i", id)
                .query((rs, n) -> new Object[]{rs.getLong(1), rs.getString(2), rs.getLong(3), rs.getObject(4) == null ? null : rs.getLong(4)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("월급 지급 기록을 찾을 수 없습니다: " + id));
        jdbc.sql("DELETE FROM wage_payment WHERE id = :i").param("i", id).update();
        if (row[3] != null) jdbc.sql("DELETE FROM ledger_entry WHERE id = :i").param("i", row[3]).update();
        audit.record("WAGE_PAYMENT", id, "DELETE", Map.of("workerId", row[0], "month", row[1], "amount", row[2]), null);
    }

    // ───────────────────────── 운송비 월말 지급 ─────────────────────────

    public record TransportRow(String transporter, long boxes, long amount, int settlements, Long paymentId, Long paidAmount, LocalDate paidAt, boolean changed) {}

    public record TransportMonth(String month, LocalDate defaultPayDate, List<TransportRow> rows, long dueTotal, long paidTotal) {}

    private static final String NOBODY = "(운송자 미지정)";

    /** 그 달 입고분의 확정된 정산에서 공제한 운송비를 운송자별로 합친다. 재정산·취소는 반영되고, 이미 지급한 뒤 금액이 바뀌면 changed = true */
    public TransportMonth transport(String monthText) {
        YearMonth month = LedgerRules.checkMonth(monthText);
        record Cur(String name, long boxes, long amount, int count) {}
        List<Cur> cur = jdbc.sql("""
                SELECT COALESCE(NULLIF(TRIM(m.transporter_name), ''), :nobody), COALESCE(SUM(sd.qty), 0), SUM(sd.amount), COUNT(DISTINCT s.id)
                  FROM settlement_deduction sd
                  JOIN settlement s ON s.id = sd.settlement_id AND s.status = 'CONFIRMED'
                  JOIN receipt r ON r.id = s.receipt_id
                  JOIN member m ON m.id = s.member_id
                 WHERE sd.type = 'TRANSPORT' AND r.receipt_date BETWEEN :f AND :t
                 GROUP BY 1 ORDER BY 1
                """).param("nobody", NOBODY).param("f", month.atDay(1)).param("t", month.atEndOfMonth())
                .query((rs, n) -> new Cur(rs.getString(1), rs.getLong(2), rs.getLong(3), rs.getInt(4))).list();
        record Pd(long id, long amount, LocalDate at) {}
        Map<String, Pd> paid = new HashMap<>();
        jdbc.sql("SELECT id, transporter_name, amount, paid_at FROM transport_payment WHERE pay_month = :m").param("m", month.toString())
                .query((rs, n) -> { paid.put(rs.getString(2), new Pd(rs.getLong(1), rs.getLong(3), rs.getDate(4).toLocalDate())); return 0; }).list();
        Set<String> names = new LinkedHashSet<>();
        cur.forEach(c -> names.add(c.name()));
        names.addAll(paid.keySet());
        List<TransportRow> rows = new ArrayList<>();
        for (String n : names) {
            Cur c = cur.stream().filter(x -> x.name().equals(n)).findFirst().orElse(new Cur(n, 0, 0, 0));
            Pd p = paid.get(n);
            rows.add(new TransportRow(n, c.boxes(), c.amount(), c.count(), p == null ? null : p.id(), p == null ? null : p.amount(), p == null ? null : p.at(), p != null && p.amount() != c.amount()));
        }
        return new TransportMonth(month.toString(), month.atEndOfMonth(), rows,
                rows.stream().filter(r -> r.paymentId() == null).mapToLong(TransportRow::amount).sum(),
                rows.stream().filter(r -> r.paymentId() != null).mapToLong(TransportRow::paidAmount).sum());
    }

    public record TransportPayInput(String month, String transporter, LocalDate paidAt, Long accountId) {
        public TransportPayInput(String month, String transporter, LocalDate paidAt) { this(month, transporter, paidAt, null); }
    }

    /** 운송자별 월말 지급 기록: 그 달 공제 합계를 한 번에 지급한 것으로 기록하고 법인통장 지출(운송비)도 만든다 */
    @Transactional
    public long payTransport(TransportPayInput in, LocalDate today) {
        if (in == null) throw new IllegalArgumentException("지급 정보가 없습니다");
        YearMonth month = LedgerRules.checkMonth(in.month());
        String name = LedgerRules.checkWorkerName(in.transporter());
        var row = transport(month.toString()).rows().stream().filter(r -> r.transporter().equals(name)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("%s 에 %s 운송비 공제 내역이 없습니다".formatted(name, month)));
        if (row.paymentId() != null) throw new IllegalArgumentException("%s 님의 %s 운송비는 이미 지급 기록이 있습니다".formatted(name, month));
        long amount = LedgerRules.checkAmount(row.amount(), "운송비 지급액");
        LocalDate paidAt = LedgerRules.checkDate(in.paidAt() != null ? in.paidAt() : LedgerRules.endOfMonth(month), today, "지급일");
        long ledger = autoEntry(paidAt, LedgerRules.TRANSPORT, amount, "%s %s 운송비".formatted(name, month), in.accountId());
        var kh = new GeneratedKeyHolder();
        jdbc.sql("INSERT INTO transport_payment (pay_month, transporter_name, boxes, amount, paid_at, ledger_id) VALUES (:m, :t, :b, :a, :p, :l)")
                .param("m", month.toString()).param("t", name).param("b", row.boxes()).param("a", amount).param("p", paidAt).param("l", ledger).update(kh);
        long id = kh.getKey().longValue();
        audit.record("TRANSPORT_PAYMENT", id, "CREATE", null, Map.of("month", month.toString(), "transporter", name, "amount", amount, "paidAt", paidAt));
        return id;
    }

    @Transactional
    public void cancelTransport(long id) {
        var row = jdbc.sql("SELECT pay_month, transporter_name, amount, ledger_id FROM transport_payment WHERE id = :i").param("i", id)
                .query((rs, n) -> new Object[]{rs.getString(1), rs.getString(2), rs.getLong(3), rs.getObject(4) == null ? null : rs.getLong(4)}).optional()
                .orElseThrow(() -> new IllegalArgumentException("운송비 지급 기록을 찾을 수 없습니다: " + id));
        jdbc.sql("DELETE FROM transport_payment WHERE id = :i").param("i", id).update();
        if (row[3] != null) jdbc.sql("DELETE FROM ledger_entry WHERE id = :i").param("i", row[3]).update();
        audit.record("TRANSPORT_PAYMENT", id, "DELETE", Map.of("month", row[0], "transporter", row[1], "amount", row[2]), null);
    }

    // ───────────────────────── 회계연도 요약 ─────────────────────────

    public record MonthTotal(String month, long in, long out) {}

    public record CategoryTotal(String category, long amount) {}

    public record PayRow(String month, String name, long amount, LocalDate paidAt) {}

    public record Summary(LocalDate from, LocalDate to, List<MonthTotal> months, List<CategoryTotal> income, List<CategoryTotal> expense,
                          long totalIn, long totalOut, long net, List<PayRow> wages, List<PayRow> transports,
                          Long accountId, String accountName, List<AccountTotal> accounts) {}

    public record AccountTotal(long accountId, String name, long in, long out) {}

    /** anchor 가 속한 회계연도(시작 월은 설정 fiscal.year.start, 기본 7월)의 항목별 수입·지출 */
    public Summary summary(LocalDate anchor, Long accountId) {
        Account filter = accountId == null ? null : account(accountId);
        LocalDate[] fy = LedgerRules.fiscalYear(anchor, Integer.parseInt(master.setting("fiscal.year.start", "07")));
        Map<String, long[]> byMonth = new LinkedHashMap<>();
        for (YearMonth m = YearMonth.from(fy[0]); !m.isAfter(YearMonth.from(fy[1])); m = m.plusMonths(1)) byMonth.put(m.toString(), new long[2]);
        Map<String, Long> inCat = new TreeMap<>(), outCat = new TreeMap<>();
        jdbc.sql("""
                SELECT DATE_FORMAT(entry_date, '%Y-%m'), direction, category, SUM(amount) FROM ledger_entry
                 WHERE entry_date BETWEEN :f AND :t AND (:a IS NULL OR account_id = :a) GROUP BY 1, 2, 3
                """).param("f", fy[0]).param("t", fy[1]).param("a", accountId).query((rs, n) -> {
            boolean in = "IN".equals(rs.getString(2));
            byMonth.get(rs.getString(1))[in ? 0 : 1] += rs.getLong(4);
            (in ? inCat : outCat).merge(rs.getString(3), rs.getLong(4), Long::sum);
            return 0;
        }).list();
        List<CategoryTotal> income = inCat.entrySet().stream().map(e -> new CategoryTotal(e.getKey(), e.getValue())).toList();
        List<CategoryTotal> expense = outCat.entrySet().stream().map(e -> new CategoryTotal(e.getKey(), e.getValue())).toList();
        List<MonthTotal> months = byMonth.entrySet().stream().map(e -> new MonthTotal(e.getKey(), e.getValue()[0], e.getValue()[1])).toList();
        String fm = YearMonth.from(fy[0]).toString(), tm = YearMonth.from(fy[1]).toString();
        List<PayRow> wages = jdbc.sql("""
                SELECT w.pay_month, k.name, w.amount, w.paid_at FROM wage_payment w JOIN worker k ON k.id = w.worker_id
                  LEFT JOIN ledger_entry e ON e.id = w.ledger_id
                 WHERE w.pay_month BETWEEN :f AND :t AND (:a IS NULL OR COALESCE(e.account_id, 1) = :a) ORDER BY w.pay_month, k.id
                """).param("f", fm).param("t", tm).param("a", accountId).query((rs, n) -> new PayRow(rs.getString(1), rs.getString(2), rs.getLong(3), rs.getDate(4).toLocalDate())).list();
        List<PayRow> transports = jdbc.sql("""
                SELECT p.pay_month, p.transporter_name, p.amount, p.paid_at FROM transport_payment p LEFT JOIN ledger_entry e ON e.id = p.ledger_id
                 WHERE p.pay_month BETWEEN :f AND :t AND (:a IS NULL OR COALESCE(e.account_id, 1) = :a) ORDER BY p.pay_month, p.id
                """).param("f", fm).param("t", tm).param("a", accountId).query((rs, n) -> new PayRow(rs.getString(1), rs.getString(2), rs.getLong(3), rs.getDate(4).toLocalDate())).list();
        long in = income.stream().mapToLong(CategoryTotal::amount).sum(), out = expense.stream().mapToLong(CategoryTotal::amount).sum();
        List<AccountTotal> accounts = jdbc.sql("""
                SELECT a.id, a.name, COALESCE(SUM(CASE WHEN e.direction = 'IN' THEN e.amount END), 0), COALESCE(SUM(CASE WHEN e.direction = 'OUT' THEN e.amount END), 0)
                  FROM bank_account a LEFT JOIN ledger_entry e ON e.account_id = a.id AND e.entry_date BETWEEN :f AND :t
                 GROUP BY a.id, a.name, a.sort_order, a.active HAVING a.active = TRUE OR COUNT(e.id) > 0 ORDER BY a.sort_order, a.id
                """).param("f", fy[0]).param("t", fy[1]).query((rs, n) -> new AccountTotal(rs.getLong(1), rs.getString(2), rs.getLong(3), rs.getLong(4))).list();
        return new Summary(fy[0], fy[1], months, income, expense, in, out, in - out, wages, transports,
                filter == null ? null : filter.id(), filter == null ? null : filter.name(), accounts);
    }
}
