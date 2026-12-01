package kr.hwangso.settle.statement;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/statements")
public class StatementController {

    private final StatementService service;
    private final StatementExport export;

    public StatementController(StatementService service, StatementExport export) {
        this.service = service;
        this.export = export;
    }

    /** 정산서 내용(JSON) — 화면 미리보기·인쇄용. 이전 판·취소된 정산도 볼 수 있고 경고 문구가 붙는다. */
    @GetMapping("/{id}")
    public StatementData one(@PathVariable long id, @RequestParam(required = false) Long issuerId) {
        return service.load(id, issuerId);
    }

    /** 한 건 내려받기: pdf / png / xlsx */
    @GetMapping("/{id}/{format}")
    public ResponseEntity<byte[]> download(@PathVariable long id, @PathVariable String format,
                                           @RequestParam(required = false) Long issuerId) {
        StatementExport.Format f = StatementExport.Format.of(format);
        StatementData d = service.load(id, issuerId);
        StatementExport.NamedFile file = export.files(List.of(d), f).get(0);
        return attachment(file.name(), f.mime, file.bytes());
    }

    /** 여러 건을 PDF 한 파일로(장마다 한 쪽, 한꺼번에 인쇄용) */
    @GetMapping("/all.pdf")
    public ResponseEntity<byte[]> allPdf(@RequestParam List<Long> ids, @RequestParam(required = false) Long issuerId) {
        List<StatementData> list = service.loadMany(ids, issuerId);
        return attachment("정산서_" + list.get(0).settleDate() + ".pdf", "application/pdf", StatementPdf.pdf(list));
    }

    /** 여러 건을 회원별 파일로 묶은 ZIP */
    @GetMapping("/all.zip")
    public ResponseEntity<byte[]> allZip(@RequestParam List<Long> ids, @RequestParam String format,
                                         @RequestParam(required = false) Long issuerId) {
        StatementExport.Format f = StatementExport.Format.of(format);
        List<StatementData> list = service.loadMany(ids, issuerId);
        byte[] zip = export.zip(export.files(list, f));
        return attachment("정산서_" + list.get(0).settleDate() + "_" + f.ext + ".zip", "application/zip", zip);
    }

    public record SaveRequest(List<Long> ids, String format, Long issuerId, boolean openFolder) {}

    /** 저장 폴더에 회원별 파일로 저장(PC 카톡 채팅방에 끌어다 놓기용) */
    @PostMapping("/save")
    public Map<String, Object> save(@RequestBody SaveRequest req) {
        StatementExport.Format f = StatementExport.Format.of(req.format());
        List<StatementData> list = service.loadMany(req.ids(), req.issuerId());
        StatementExport.Saved saved = export.save(list, f, list.get(0).settleDate());
        boolean opened = req.openFolder() && export.openFolder(saved.folder());
        return Map.of("folder", saved.folder(), "files", saved.files(), "opened", opened);
    }

    private static ResponseEntity<byte[]> attachment(String name, String mime, byte[] bytes) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType(mime))
                .body(bytes);
    }
}
