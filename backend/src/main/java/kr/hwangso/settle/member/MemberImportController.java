package kr.hwangso.settle.member;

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
import java.util.List;
import java.util.Locale;

/** 회원 명단 엑셀 일괄 등록: 양식 내려받기, 미리보기, 등록 */
@RestController
@RequestMapping("/api/member-import")
public class MemberImportController {

    private static final long MAX_BYTES = 5L * 1024 * 1024;

    private final MemberImportService service;

    public MemberImportController(MemberImportService service) {
        this.service = service;
    }

    @GetMapping("/template.xlsx")
    public ResponseEntity<byte[]> template() {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("회원명단_양식.xlsx", StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .body(MemberImportXlsx.template());
    }

    @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public MemberImportService.Result preview(@RequestParam("files") List<MultipartFile> files,
                                              @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate defaultJoinedAt,
                                              @RequestParam(required = false) String feeStartMonth) throws IOException {
        return service.run(single(files), defaultJoinedAt, feeStartMonth, false);
    }

    @PostMapping(value = "/commit", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public MemberImportService.Result commit(@RequestParam("files") List<MultipartFile> files,
                                             @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate defaultJoinedAt,
                                             @RequestParam(required = false) String feeStartMonth) throws IOException {
        return service.run(single(files), defaultJoinedAt, feeStartMonth, true);
    }

    private static byte[] single(List<MultipartFile> files) throws IOException {
        if (files == null || files.size() != 1 || files.get(0).isEmpty()) throw new IllegalArgumentException("엑셀 파일을 한 개 골라 주세요");
        MultipartFile f = files.get(0);
        String n = f.getOriginalFilename() == null ? "" : f.getOriginalFilename().toLowerCase(Locale.ROOT);
        if (!n.endsWith(".xlsx")) throw new IllegalArgumentException("엑셀(.xlsx) 파일만 올릴 수 있습니다: " + f.getOriginalFilename());
        if (f.getSize() > MAX_BYTES) throw new IllegalArgumentException("파일이 너무 큽니다(5MB 이하)");
        return f.getBytes();
    }
}
