package kr.hwangso.settle.settlement;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/settlements")
public class SettlementController {

    private final SettlementService service;

    public SettlementController(SettlementService service) {
        this.service = service;
    }

    /** 미정산 선별 목록 */
    @GetMapping("/pending")
    public List<SettlementService.PendingReceipt> pending() {
        return service.pending();
    }

    /** 쿠팡 입금이 기록되지 않아 이번 정산에서 빠지는 선별 건(F13) */
    @GetMapping("/held")
    public List<SettlementService.HeldReceipt> held() {
        return service.held();
    }

    /** 공판장 등급별 미정산 선별 박스(시세 화면 공판 결과 입력의 참고 표시) */
    @GetMapping("/market-pending")
    public List<SettlementService.MarketPending> marketPending() {
        return service.marketPending();
    }

    /** 저장하지 않고 계산만(정산 화면 미리보기) */
    @PostMapping("/preview")
    public SettlementService.Preview preview(@RequestBody SettlementService.PreviewRequest req) {
        return service.preview(req);
    }

    /** 확정(한 회원). 이미 확정된 선별 건이면 재정산(사유 필수, 그 회원의 가장 최근 정산만). 서버가 다시 계산하므로 화면 합계는 보내지 않는다. */
    @PostMapping("/confirm")
    public Map<String, Long> confirm(@RequestBody SettlementService.PreviewRequest req) {
        return Map.of("settlementId", service.confirm(req));
    }

    /** 일괄 정산 미리보기: 등급별 평균 시세·선별/판매 수량 대조·전 회원 정산 결과(저장하지 않음) */
    @PostMapping("/batch/preview")
    public SettlementService.BatchPreview previewBatch(@RequestBody SettlementService.BatchRequest req) {
        return service.previewBatch(req);
    }

    /** 일괄 확정: 전 회원을 한 번에 저장(하나라도 안 되면 아무것도 저장하지 않음) */
    @PostMapping("/batch/confirm")
    public SettlementService.BatchConfirm confirmBatch(@RequestBody SettlementService.BatchRequest req) {
        return service.confirmBatch(req);
    }

    /** 일괄 정산 한 묶음 취소(입금 처리된 정산이 없을 때만). 사유 필수. */
    @PostMapping("/batch/{id}/cancel")
    public void cancelBatch(@PathVariable long id, @RequestBody CancelRequest req) {
        service.cancelBatch(id, req.reason());
    }

    public record CancelRequest(String reason) {}

    /** 정산 취소(입고가 미정산으로 돌아감). 사유 필수, 그 회원의 가장 최근 정산만. */
    @PostMapping("/{id}/cancel")
    public void cancel(@PathVariable long id, @RequestBody CancelRequest req) {
        service.cancel(id, req.reason());
    }

    /** 정산일 기간의 정산 내역(재정산 화면) */
    @GetMapping
    public List<SettlementService.Listed> list(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(required = false) Long memberId,
            @RequestParam(defaultValue = "false") boolean includeOld) {
        return service.list(from, to, memberId, includeOld);
    }

    /** 입금 처리 목록(정산일 기준). v1.6: 인터넷뱅킹 대량이체용 엑셀은 없다 — 반장님이 정산서 금액을 보고 직접 이체하고 입금 완료를 표시한다 */
    @GetMapping("/transfers")
    public List<SettlementService.Transfer> transfers(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return service.transfers(date);
    }

    @PostMapping("/transfers/mark-all")
    public Map<String, Integer> markAll(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return Map.of("marked", service.markAllTransferred(date));
    }

    @PostMapping("/{id}/sent")
    public void sent(@PathVariable long id) {
        service.markSent(id, true);
    }

    @DeleteMapping("/{id}/sent")
    public void unsent(@PathVariable long id) {
        service.markSent(id, false);
    }

    @PostMapping("/{id}/transferred")
    public void transferred(@PathVariable long id) {
        service.markTransferred(id, true);
    }

    @DeleteMapping("/{id}/transferred")
    public void untransferred(@PathVariable long id) {
        service.markTransferred(id, false);
    }
}
