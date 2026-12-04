package kr.hwangso.settle.receipt;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/receipts")
public class ReceiptController {

    private final ReceiptService service;

    public ReceiptController(ReceiptService service) {
        this.service = service;
    }

    @GetMapping("/grid")
    public ReceiptGrid grid(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                            @RequestParam(defaultValue = "1") int seq) {
        return service.grid(date, seq);
    }

    @PutMapping("/grid")
    public ReceiptGrid save(@RequestBody ReceiptGrid.SaveRequest req) {
        List<String> notices = service.save(req);
        return service.grid(req.date(), req.seq()).withNotices(notices);
    }

    /** 최근 입력 현황(날짜·회차별 회원 수·환산 박스) */
    @GetMapping("/summary")
    public List<ReceiptGrid.Day> summary(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                         @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.summary(from, to);
    }
}
