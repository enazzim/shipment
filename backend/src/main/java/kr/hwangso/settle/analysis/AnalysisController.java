package kr.hwangso.settle.analysis;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

@RestController
@RequestMapping("/api/analysis")
public class AnalysisController {

    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private static final String ISO = "yyyy-MM-dd";

    private final AnalysisService service;

    public AnalysisController(AnalysisService service) {
        this.service = service;
    }

    @GetMapping("/markets")
    public AnalysisService.Markets markets(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to) {
        return service.markets(from, to);
    }

    @GetMapping("/markets.xlsx")
    public ResponseEntity<byte[]> marketsXlsx(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to) {
        return xlsx("공판장별실적_%s_%s.xlsx".formatted(from, to), AnalysisXlsx.markets(service.markets(from, to)));
    }

    @GetMapping("/incu")
    public AnalysisService.IncuCompare incu(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to,
                                            @RequestParam(required = false) Integer lag, @RequestParam(required = false) Double tolerance) {
        return service.incuCompare(from, to, lag, tolerance);
    }

    @GetMapping("/incu.xlsx")
    public ResponseEntity<byte[]> incuXlsx(@RequestParam @DateTimeFormat(pattern = ISO) LocalDate from, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate to,
                                           @RequestParam(required = false) Integer lag, @RequestParam(required = false) Double tolerance) {
        return xlsx("인큐대비출하_%s_%s.xlsx".formatted(from, to), AnalysisXlsx.incu(service.incuCompare(from, to, lag, tolerance)));
    }

    @GetMapping("/grade-ratio")
    public AnalysisService.GradeRatio gradeRatio(@RequestParam AnalysisRules.Span span, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate date) {
        return service.gradeRatio(span, date);
    }

    @GetMapping("/grade-ratio.xlsx")
    public ResponseEntity<byte[]> gradeRatioXlsx(@RequestParam AnalysisRules.Span span, @RequestParam @DateTimeFormat(pattern = ISO) LocalDate date,
                                                 @RequestParam(defaultValue = "false") boolean byAmount, @RequestParam(defaultValue = "true") boolean withRank) {
        var g = service.gradeRatio(span, date);
        return xlsx("등급비율_%s_%s.xlsx".formatted(g.from(), g.to()), AnalysisXlsx.gradeRatio(g, byAmount, withRank));
    }

    private static ResponseEntity<byte[]> xlsx(String name, byte[] bytes) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType(XLSX))
                .body(bytes);
    }
}
