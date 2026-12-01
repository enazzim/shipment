package kr.hwangso.settle.incu;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/incu")
public class IncuController {

    private static final String ISO = "yyyy-MM-dd";

    private final IncuService service;

    public IncuController(IncuService service) {
        this.service = service;
    }

    @GetMapping("/overview")
    public IncuService.Overview overview() {
        return service.overview(LocalDate.now());
    }

    @GetMapping("/items")
    public List<IncuService.Item> items() {
        return service.items(LocalDate.now());
    }

    @PostMapping("/items")
    public Map<String, Long> createItem(@RequestBody IncuService.ItemInput in) {
        return Map.of("id", service.createItem(in));
    }

    @PutMapping("/items/{id}")
    public void updateItem(@PathVariable long id, @RequestBody IncuService.ItemInput in) {
        service.updateItem(id, in);
    }

    @GetMapping("/items/{id}/prices")
    public List<IncuService.Price> prices(@PathVariable long id) {
        return service.prices(id);
    }

    @PostMapping("/prices")
    public Map<String, Long> addPrice(@RequestBody IncuService.PriceInput in) {
        return Map.of("id", service.addPrice(in, LocalDate.now()));
    }

    @GetMapping("/purchases")
    public List<IncuService.Purchase> purchases(@RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate from,
                                                @RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate to) {
        return service.purchases(from, to);
    }

    @PostMapping("/purchases")
    public Map<String, Long> addPurchase(@RequestBody IncuService.PurchaseInput in) {
        return Map.of("id", service.addPurchase(in, LocalDate.now()));
    }

    @DeleteMapping("/purchases/{id}")
    public void deletePurchase(@PathVariable long id) {
        service.deletePurchase(id);
    }

    @GetMapping("/payments")
    public List<IncuService.Payment> payments() {
        return service.payments();
    }

    @PostMapping("/payments")
    public Map<String, Long> addPayment(@RequestBody IncuService.PaymentInput in) {
        return Map.of("id", service.addPayment(in, LocalDate.now()));
    }

    @DeleteMapping("/payments/{id}")
    public void deletePayment(@PathVariable long id) {
        service.deletePayment(id);
    }

    @GetMapping("/issues")
    public List<IncuService.Issue> issues(@RequestParam(required = false) Long memberId,
                                          @RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate from,
                                          @RequestParam(required = false) @DateTimeFormat(pattern = ISO) LocalDate to) {
        return service.issues(memberId, from, to);
    }

    @PostMapping("/issues")
    public Map<String, Long> addIssue(@RequestBody IncuService.IssueInput in) {
        return Map.of("id", service.addIssue(in, LocalDate.now()));
    }

    @DeleteMapping("/issues/{id}")
    public void deleteIssue(@PathVariable long id) {
        service.deleteIssue(id);
    }

    @PostMapping("/issues/{id}/paid-direct")
    public void paidDirect(@PathVariable long id) {
        service.setPaidDirect(id, true);
    }

    @DeleteMapping("/issues/{id}/paid-direct")
    public void unpaidDirect(@PathVariable long id) {
        service.setPaidDirect(id, false);
    }

    @GetMapping("/stocktakes")
    public List<IncuService.Stocktake> stocktakes(@RequestParam(required = false) Long itemId) {
        return service.stocktakes(itemId);
    }

    @PostMapping("/stocktakes")
    public Map<String, Long> addStocktake(@RequestBody IncuService.StocktakeInput in) {
        return Map.of("id", service.addStocktake(in, LocalDate.now()));
    }

    @DeleteMapping("/stocktakes/{id}")
    public void deleteStocktake(@PathVariable long id) {
        service.deleteStocktake(id);
    }
}
