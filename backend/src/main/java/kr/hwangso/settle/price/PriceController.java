package kr.hwangso.settle.price;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/prices")
public class PriceController {

    private final PriceService service;

    public PriceController(PriceService service) {
        this.service = service;
    }

    @GetMapping("/weekly")
    public Map<String, Object> weekly(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return Map.of("weekStart", PriceService.weekStartOf(date), "prices", service.weeklyPrices(date));
    }

    @PutMapping("/weekly")
    public void saveWeekly(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                           @RequestBody Map<String, Long> prices) {
        service.saveWeeklyPrices(date, prices);
    }

    @GetMapping("/auctions")
    public List<PriceService.Auction> auctions(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                               @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.auctions(from, to);
    }

    @GetMapping("/weekly/recent")
    public List<PriceService.WeekPrices> recentWeekly(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
                                                      @RequestParam(defaultValue = "8") int weeks) {
        return service.recentWeekly(date, weeks);
    }

    @PostMapping("/auctions")
    public Map<String, List<Long>> addAuctions(@RequestBody List<PriceService.Auction> rows) {
        return Map.of("ids", service.addAuctions(rows));
    }

    @PutMapping("/auctions/{id}")
    public void updateAuction(@PathVariable long id, @RequestBody PriceService.Auction row) {
        service.updateAuction(id, row);
    }

    @DeleteMapping("/auctions/{id}")
    public void deleteAuction(@PathVariable long id) {
        service.deleteAuction(id);
    }

    @GetMapping("/average")
    public Map<String, Long> average(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                     @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.averageMarketPrices(from, to);
    }
}
