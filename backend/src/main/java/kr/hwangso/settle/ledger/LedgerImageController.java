package kr.hwangso.settle.ledger;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** 입출금 기록의 영수증 사진: 여러 장 올리기·보기·지우기 */
@RestController
@RequestMapping("/api/ledger")
public class LedgerImageController {

    private final LedgerImageService service;

    public LedgerImageController(LedgerImageService service) {
        this.service = service;
    }

    @GetMapping("/entries/{id}/images")
    public List<LedgerImageService.Image> list(@PathVariable long id) {
        return service.list(id);
    }

    @PostMapping(value = "/entries/{id}/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public List<LedgerImageService.Image> upload(@PathVariable long id, @RequestParam("files") List<MultipartFile> files) throws IOException {
        List<LedgerImageService.Upload> ups = new ArrayList<>();
        for (MultipartFile f : files) ups.add(new LedgerImageService.Upload(f.getOriginalFilename(), f.getBytes()));
        return service.add(id, ups);
    }

    /** 기간 안의 기록별 사진 장수(목록에 "사진 n장"을 보이는 데 쓴다) */
    @GetMapping("/images/counts")
    public Map<Long, Integer> counts(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                     @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return service.counts(from, to);
    }

    @GetMapping("/images/{id}")
    public ResponseEntity<byte[]> image(@PathVariable long id) {
        return jpeg(service.bytes(id, false));
    }

    @GetMapping("/images/{id}/thumb")
    public ResponseEntity<byte[]> thumb(@PathVariable long id) {
        return jpeg(service.bytes(id, true));
    }

    @DeleteMapping("/images/{id}")
    public void delete(@PathVariable long id) {
        service.delete(id);
    }

    private static ResponseEntity<byte[]> jpeg(java.util.Optional<byte[]> b) {
        return b.map(x -> ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG)
                        .cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePrivate()).body(x))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
