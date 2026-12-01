package kr.hwangso.settle.report;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/reports")
public class ReportController {

    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final String ISO = "yyyy-MM-dd";

    private final ReportService service;

    public ReportController(ReportService service) {
        this.service = service;
    }

    @GetMapping("/member-detail")
    public ReportService.Detail detail(@RequestParam long memberId,
                                       @RequestParam @DateTimeFormat(pattern = ISO) LocalDate from,
                                       @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to) {
        return service.memberDetail(memberId, from, to);
    }

    @GetMapping("/member-detail.xlsx")
    public ResponseEntity<byte[]> detailXlsx(@RequestParam long memberId,
                                             @RequestParam @DateTimeFormat(pattern = ISO) LocalDate from,
                                             @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to) {
        var d = service.memberDetail(memberId, from, to);
        return xlsx("판매상세_%02d_%s_%s_%s.xlsx".formatted(d.memberNo(), safe(d.memberName()), from, to), ReportXlsx.detail(d));
    }

    @GetMapping("/intake")
    public IntakeReportRules.Report intake(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from,
                                           @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to,
                                           @RequestParam(defaultValue = "false") boolean onlyIssues) {
        return service.intake(from, to, onlyIssues);
    }

    @GetMapping("/intake.xlsx")
    public ResponseEntity<byte[]> intakeXlsx(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from,
                                             @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to,
                                             @RequestParam(defaultValue = "false") boolean onlyIssues) {
        return xlsx("원물대조표_%s_%s.xlsx".formatted(from, to), ReportXlsx.intake(service.intake(from, to, onlyIssues)));
    }

    @GetMapping("/yearly")
    public ReportService.Yearly yearly(@RequestParam int year, @RequestParam(defaultValue = "false") boolean includeNh) {
        return service.yearly(year, includeNh);
    }

    @GetMapping("/yearly.xlsx")
    public ResponseEntity<byte[]> yearlyXlsx(@RequestParam int year, @RequestParam(defaultValue = "false") boolean includeNh) {
        return xlsx("연간판매액_%d.xlsx".formatted(year), ReportXlsx.yearly(service.yearly(year, includeNh)));
    }

    @GetMapping("/by-outlet")
    public ReportService.ByOutlet byOutlet(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from,
                                           @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to) {
        return service.byOutlet(from, to);
    }

    @GetMapping("/by-outlet.xlsx")
    public ResponseEntity<byte[]> byOutletXlsx(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from,
                                               @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to) {
        return xlsx("출고처별합계_%s_%s.xlsx".formatted(from, to), ReportXlsx.byOutlet(service.byOutlet(from, to)));
    }

    private static String safe(String s) {
        String t = s.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "").trim();
        return t.isEmpty() ? "회원" : t;
    }

    private static ResponseEntity<byte[]> xlsx(String name, byte[] bytes) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType(XLSX))
                .body(bytes);
    }
}
