package kr.hwangso.settle.ledger;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/ledger")
public class LedgerController {

    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final String ISO = "yyyy-MM-dd";

    private final LedgerService service;

    public LedgerController(LedgerService service) {
        this.service = service;
    }

    @GetMapping("/entries")
    public LedgerService.EntryList entries(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to,
                                           @RequestParam(required = false) String direction, @RequestParam(required = false) String category,
                                           @RequestParam(required = false) Long accountId) {
        return service.entries(from, to, direction, category, accountId);
    }

    @GetMapping("/entries.xlsx")
    public ResponseEntity<byte[]> entriesXlsx(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to,
                                              @RequestParam(required = false) String direction, @RequestParam(required = false) String category,
                                              @RequestParam(required = false) Long accountId) {
        return xlsx("입출금_%s_%s.xlsx".formatted(from, to), LedgerXlsx.entries(service.entries(from, to, direction, category, accountId)));
    }

    @PostMapping("/entries")
    public Map<String, Long> addEntry(@RequestBody LedgerService.EntryInput in) {
        return Map.of("id", service.addEntry(in, LocalDate.now()));
    }

    @PutMapping("/entries/{id}")
    public void updateEntry(@PathVariable long id, @RequestBody LedgerService.EntryInput in) {
        service.updateEntry(id, in, LocalDate.now());
    }

    @DeleteMapping("/entries/{id}")
    public void deleteEntry(@PathVariable long id) {
        service.deleteEntry(id);
    }

    @GetMapping("/accounts")
    public List<LedgerService.Account> accounts() {
        return service.accounts();
    }

    @PostMapping("/accounts")
    public Map<String, Long> addAccount(@RequestBody LedgerService.AccountInput in) {
        return Map.of("id", service.addAccount(in));
    }

    @PutMapping("/accounts/{id}")
    public void updateAccount(@PathVariable long id, @RequestBody LedgerService.AccountInput in) {
        service.updateAccount(id, in);
    }

    @DeleteMapping("/accounts/{id}")
    public void deleteAccount(@PathVariable long id) {
        service.deleteAccount(id);
    }

    @PostMapping("/transfers")
    public Map<String, Long> addTransfer(@RequestBody LedgerService.TransferInput in) {
        return Map.of("id", service.addTransfer(in, LocalDate.now()));
    }

    /** 이체의 두 줄 중 아무 줄 번호 */
    @DeleteMapping("/transfers/{entryId}")
    public void cancelTransfer(@PathVariable long entryId) {
        service.cancelTransfer(entryId);
    }

    @GetMapping("/categories")
    public Map<String, List<String>> categories() {
        return Map.of("IN", LedgerRules.IN_CATEGORIES, "OUT", LedgerRules.OUT_CATEGORIES);
    }

    @GetMapping("/workers")
    public List<LedgerService.Worker> workers() {
        return service.workers();
    }

    @PostMapping("/workers")
    public Map<String, Long> addWorker(@RequestBody LedgerService.WorkerInput in) {
        return Map.of("id", service.addWorker(in));
    }

    @PutMapping("/workers/{id}")
    public void updateWorker(@PathVariable long id, @RequestBody LedgerService.WorkerInput in) {
        service.updateWorker(id, in);
    }

    @GetMapping("/wages")
    public LedgerService.WageMonth wages(@RequestParam String month) {
        return service.wages(month);
    }

    @PostMapping("/wages")
    public Map<String, Long> payWage(@RequestBody LedgerService.WagePayInput in) {
        return Map.of("id", service.payWage(in, LocalDate.now()));
    }

    @DeleteMapping("/wages/{id}")
    public void cancelWage(@PathVariable long id) {
        service.cancelWage(id);
    }

    @GetMapping("/transport")
    public LedgerService.TransportMonth transport(@RequestParam String month) {
        return service.transport(month);
    }

    @PostMapping("/transport")
    public Map<String, Long> payTransport(@RequestBody LedgerService.TransportPayInput in) {
        return Map.of("id", service.payTransport(in, LocalDate.now()));
    }

    @DeleteMapping("/transport/{id}")
    public void cancelTransport(@PathVariable long id) {
        service.cancelTransport(id);
    }

    @GetMapping("/summary")
    public LedgerService.Summary summary(@RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate date,
                                         @RequestParam(required = false) Long accountId) {
        return service.summary(date != null ? date : LocalDate.now(), accountId);
    }

    @GetMapping("/summary.xlsx")
    public ResponseEntity<byte[]> summaryXlsx(@RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate date,
                                              @RequestParam(required = false) Long accountId) {
        var s = service.summary(date != null ? date : LocalDate.now(), accountId);
        return xlsx("수입지출요약_%s_%s.xlsx".formatted(s.from(), s.to()), LedgerXlsx.summary(s));
    }

    private static ResponseEntity<byte[]> xlsx(String name, byte[] bytes) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType(XLSX))
                .body(bytes);
    }
}
