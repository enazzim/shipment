package kr.hwangso.settle.master;

import kr.hwangso.settle.domain.settlement.RateSnapshot;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class MasterController {

    private final MasterRepository repo;
    private final MasterAdminService admin;

    public MasterController(MasterRepository repo, MasterAdminService admin) {
        this.repo = repo;
        this.admin = admin;
    }

    // ───── 다른 화면이 쓰는 조회(기존) ─────

    @GetMapping("/outlets")
    public List<Outlet> outlets(@RequestParam(defaultValue = "true") boolean activeOnly) {
        return repo.outlets(activeOnly);
    }

    @GetMapping("/rates")
    public RateSnapshot rates(@RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return repo.rateSnapshot(date != null ? date : LocalDate.now());
    }

    @GetMapping("/markets")
    public List<MasterRepository.Market> markets() {
        return repo.markets();
    }

    @GetMapping("/issuers")
    public List<MasterRepository.Issuer> issuers() {
        return repo.issuers();
    }

    // ───── F2 기준정보 편집 ─────

    @GetMapping("/master/outlets")
    public List<MasterAdminService.OutletAdmin> adminOutlets() {
        return admin.outlets();
    }

    @PostMapping("/master/outlets")
    public Map<String, Long> createOutlet(@RequestBody OutletRules.Input in) {
        return Map.of("id", admin.createOutlet(in));
    }

    @PutMapping("/master/outlets/{id}")
    public void updateOutlet(@PathVariable long id, @RequestBody OutletRules.Input in) {
        admin.updateOutlet(id, in);
    }

    @PostMapping("/master/outlets/{id}/move")
    public void moveOutlet(@PathVariable long id, @RequestParam String dir) {
        if (!dir.equals("up") && !dir.equals("down")) throw new IllegalArgumentException("이동 방향은 up 또는 down 이어야 합니다");
        admin.moveOutlet(id, dir.equals("up"));
    }

    @GetMapping("/master/rate-types")
    public List<RateRules.Meta> rateTypes() {
        return RateRules.TYPES;
    }

    @GetMapping("/master/rates")
    public List<MasterAdminService.RateRow> adminRates() {
        return admin.rates();
    }

    @PostMapping("/master/rates")
    public Map<String, Long> createRate(@RequestBody MasterAdminService.RateInput in) {
        return Map.of("id", admin.createRate(in));
    }

    @PutMapping("/master/rates/{id}")
    public void updateRate(@PathVariable long id, @RequestBody MasterAdminService.RateInput in) {
        admin.updateRate(id, in);
    }

    @DeleteMapping("/master/rates/{id}")
    public void deleteRate(@PathVariable long id) {
        admin.deleteRate(id);
    }

    @GetMapping("/master/settings")
    public MasterAdminService.Settings settings() {
        return admin.settings();
    }

    @PutMapping("/master/settings")
    public MasterAdminService.Settings saveSettings(@RequestBody MasterAdminService.Settings in) {
        return admin.saveSettings(in);
    }

    /** 입고 입력의 이상값 강조 기준 */
    @GetMapping("/master/receipt-check")
    public kr.hwangso.settle.receipt.ReceiptCheckRules.Rules receiptCheck() {
        return admin.receiptCheck();
    }

    @PutMapping("/master/receipt-check")
    public kr.hwangso.settle.receipt.ReceiptCheckRules.Rules saveReceiptCheck(@RequestBody kr.hwangso.settle.receipt.ReceiptCheckRules.Rules in) {
        return admin.saveReceiptCheck(in);
    }

    @PostMapping("/markets")
    public Map<String, Long> createMarket(@RequestBody MasterAdminService.MarketInput in) {
        return Map.of("id", admin.createMarket(in));
    }

    @PutMapping("/markets/{id}")
    public void updateMarket(@PathVariable long id, @RequestBody MasterAdminService.MarketInput in) {
        admin.updateMarket(id, in);
    }

    /** 공판장 표시 순서를 한 칸 위/아래로 옮긴다(반장님이 지정). 시세 입력 선택지·공판장별 실적 등 모든 목록이 이 순서를 따른다 */
    @PostMapping("/markets/{id}/move")
    public void moveMarket(@PathVariable long id, @RequestParam String dir) {
        admin.moveMarket(id, dir);
    }

    @PostMapping("/issuers")
    public Map<String, Long> createIssuer(@RequestBody MasterAdminService.IssuerInput in) {
        return Map.of("id", admin.createIssuer(in));
    }

    @PutMapping("/issuers/{id}")
    public void updateIssuer(@PathVariable long id, @RequestBody MasterAdminService.IssuerInput in) {
        admin.updateIssuer(id, in);
    }
}
