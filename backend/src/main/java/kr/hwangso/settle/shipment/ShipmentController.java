package kr.hwangso.settle.shipment;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/shipments")
public class ShipmentController {

    public record ShipDateInput(List<ShipmentService.Key> lines, LocalDate shipDate) {}

    private final ShipmentService service;

    public ShipmentController(ShipmentService service) {
        this.service = service;
    }

    @GetMapping("/lines")
    public List<ShipmentService.Line> lines(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.lines(from, to, LocalDate.now());
    }

    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private static ResponseEntity<byte[]> xlsx(String name, byte[] bytes) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType(XLSX))
                .body(bytes);
    }

    @GetMapping("/lines.xlsx")
    public ResponseEntity<byte[]> linesXlsx(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return xlsx("출하내역_%s_%s.xlsx".formatted(from, to), ShipmentXlsx.lines(service.lines(from, to, LocalDate.now()), from, to));
    }

    @GetMapping("/unpaid.xlsx")
    public ResponseEntity<byte[]> unpaidXlsx(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                             @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return xlsx("쿠팡미지급_%s_%s.xlsx".formatted(from, to), ShipmentXlsx.unpaid(service.lines(from, to, LocalDate.now()), from, to));
    }

    @PutMapping("/ship-date")
    public void shipDate(@RequestBody ShipDateInput in) {
        service.changeShipDate(in.lines(), in.shipDate(), LocalDate.now());
    }

    @GetMapping("/payments")
    public List<ShipmentService.Payment> payments(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                                  @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.payments(from, to, LocalDate.now());
    }

    @PostMapping("/payments")
    public ShipmentService.Registered register(@RequestBody ShipmentService.PaymentInput in) {
        return service.registerPayment(in, LocalDate.now());
    }

    @DeleteMapping("/payments/{id}")
    public void cancel(@PathVariable long id) {
        service.cancelPayment(id);
    }
}
