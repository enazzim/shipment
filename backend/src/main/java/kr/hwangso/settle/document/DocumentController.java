package kr.hwangso.settle.document;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** 작목반 문서함(F12): 문서 종류, 문서 목록·상세, 올리기·새 버전·수정·삭제, 파일 보기·내려받기 */
@RestController
@RequestMapping("/api/documents")
public class DocumentController {

    private final DocumentService service;

    public DocumentController(DocumentService service) {
        this.service = service;
    }

    // ── 문서 종류 ──

    @GetMapping("/categories")
    public List<DocumentService.Category> categories() {
        return service.categories();
    }

    @PostMapping("/categories")
    public Map<String, Long> createCategory(@RequestBody DocumentService.CategoryInput in) {
        return Map.of("id", service.createCategory(in));
    }

    @PutMapping("/categories/{id}")
    public void updateCategory(@PathVariable long id, @RequestBody DocumentService.CategoryInput in) {
        service.updateCategory(id, in);
    }

    @PostMapping("/categories/{id}/move")
    public void moveCategory(@PathVariable long id, @RequestParam String dir) {
        service.moveCategory(id, dir);
    }

    // ── 문서 ──

    @GetMapping
    public List<DocumentService.Listed> list(@RequestParam(required = false) Long category,
                                             @RequestParam(required = false) Integer year,
                                             @RequestParam(required = false) String q) {
        return service.documents(category, year, q);
    }

    @GetMapping("/{id}")
    public DocumentService.Detail detail(@PathVariable long id) {
        return service.detail(id);
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public DocumentService.Created create(@RequestParam(required = false) Long categoryId,
                                          @RequestParam(required = false) String title,
                                          @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate docDate,
                                          @RequestParam(required = false) String memo,
                                          @RequestParam(value = "files", required = false) List<MultipartFile> files) throws IOException {
        return service.create(new DocumentService.DocumentInput(categoryId, title, docDate, memo), uploads(files));
    }

    @PutMapping("/{id}")
    public void update(@PathVariable long id, @RequestBody DocumentService.DocumentInput in) {
        service.update(id, in);
    }

    @PostMapping(value = "/{id}/versions", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, Integer> addVersion(@PathVariable long id,
                                           @RequestParam(required = false) String note,
                                           @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate docDate,
                                           @RequestParam(value = "files", required = false) List<MultipartFile> files) throws IOException {
        return Map.of("versionNo", service.addVersion(id, note, docDate, uploads(files)));
    }

    @DeleteMapping("/{id}/versions/{versionId}")
    public void deleteVersion(@PathVariable long id, @PathVariable long versionId) {
        service.deleteVersion(id, versionId);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable long id) {
        service.delete(id);
    }

    // ── 파일 ──

    /** PDF·사진은 바로 보이게(inline), 나머지는 내려받게(attachment). download=true 이면 항상 내려받는다 */
    @GetMapping("/files/{fileId}")
    public ResponseEntity<byte[]> file(@PathVariable long fileId, @RequestParam(defaultValue = "false") boolean download) {
        DocumentService.Content c = service.file(fileId);
        boolean inline = c.viewable() && !download;
        ContentDisposition cd = (inline ? ContentDisposition.inline() : ContentDisposition.attachment()).filename(c.name(), StandardCharsets.UTF_8).build();
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, cd.toString())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, "private, max-age=300")
                .contentType(MediaType.parseMediaType(inline ? c.contentType() : MediaType.APPLICATION_OCTET_STREAM_VALUE))
                .contentLength(c.bytes().length)
                .body(c.bytes());
    }

    private static List<DocumentService.Upload> uploads(List<MultipartFile> files) throws IOException {
        List<DocumentService.Upload> out = new ArrayList<>();
        if (files != null) for (MultipartFile f : files) if (!f.isEmpty() || f.getOriginalFilename() != null && !f.getOriginalFilename().isBlank()) out.add(new DocumentService.Upload(f.getOriginalFilename(), f.getBytes()));
        return out;
    }
}
