package kr.hwangso.settle.statement;

import kr.hwangso.settle.master.MasterRepository;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/** 정산서를 파일로 만들어 내려받게 하거나, PC 카톡에 끌어다 놓을 저장 폴더에 쓴다. */
@Service
public class StatementExport {

    public enum Format {
        PDF("pdf", "application/pdf"), PNG("png", "image/png"),
        XLSX("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

        public final String ext, mime;

        Format(String ext, String mime) {
            this.ext = ext;
            this.mime = mime;
        }

        public static Format of(String s) {
            if (s == null) throw new IllegalArgumentException("파일 형식을 지정해 주세요(pdf, png, xlsx)");
            for (Format f : values()) if (f.ext.equalsIgnoreCase(s)) return f;
            throw new IllegalArgumentException("지원하지 않는 형식입니다: " + s + " (pdf, png, xlsx 중에서 고르세요)");
        }
    }

    public record NamedFile(String name, byte[] bytes) {}

    public record Saved(String folder, List<String> files) {}

    public static final int PNG_DPI = 150;

    private final MasterRepository master;

    public StatementExport(MasterRepository master) {
        this.master = master;
    }

    /** 정산서마다 한 파일. PDF 도 장마다 따로 만든다(회원에게 1:1 로 보내므로). */
    public List<NamedFile> files(List<StatementData> list, Format format) {
        List<NamedFile> out = new ArrayList<>();
        switch (format) {
            case PNG -> {
                List<byte[]> pngs = StatementPdf.png(list, PNG_DPI);
                for (int i = 0; i < list.size(); i++) out.add(new NamedFile(list.get(i).fileBase() + ".png", pngs.get(i)));
            }
            case PDF -> {
                for (StatementData d : list) out.add(new NamedFile(d.fileBase() + ".pdf", StatementPdf.pdf(List.of(d))));
            }
            case XLSX -> {
                for (StatementData d : list) out.add(new NamedFile(d.fileBase() + ".xlsx", StatementXlsx.build(d)));
            }
        }
        return uniqueNames(out);
    }

    /** 같은 회원·입고일 파일 이름이 겹치면(한 회원이 같은 날 두 번 입고 등) 뒤에 번호를 붙인다 */
    static List<NamedFile> uniqueNames(List<NamedFile> in) {
        List<NamedFile> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (NamedFile f : in) {
            String name = f.name();
            int dot = name.lastIndexOf('.');
            String base = name.substring(0, dot), ext = name.substring(dot);
            for (int n = 2; !seen.add(name); n++) name = base + "(" + n + ")" + ext;
            out.add(new NamedFile(name, f.bytes()));
        }
        return out;
    }

    public byte[] zip(List<NamedFile> files) {
        try (ByteArrayOutputStream bos = new ByteArrayOutputStream();
             ZipOutputStream zip = new ZipOutputStream(bos, StandardCharsets.UTF_8)) {
            for (NamedFile f : files) {
                zip.putNextEntry(new ZipEntry(f.name()));
                zip.write(f.bytes());
                zip.closeEntry();
            }
            zip.finish();
            return bos.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("압축 파일을 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    /** 저장 폴더: 환경변수 HWANGSO_EXPORT_DIR, 설정(export.dir), 기본값(내 문서\황소작목반 정산서) 순서 */
    public Path baseDir() {
        String env = System.getenv("HWANGSO_EXPORT_DIR");
        if (env != null && !env.isBlank()) return Path.of(env.trim());
        String configured = master.setting("export.dir", "");
        if (configured != null && !configured.isBlank()) return Path.of(configured.trim());
        return Path.of(System.getProperty("user.home"), "Documents", "황소작목반 정산서");
    }

    /** 정산일별 하위 폴더에 저장한다. 같은 이름의 파일은 덮어쓴다(다시 만들었을 때 최신 것만 남도록). */
    public Saved save(List<StatementData> list, Format format, LocalDate settleDate) {
        Path dir = baseDir().resolve(settleDate.toString());
        try {
            Files.createDirectories(dir);
            List<String> names = new ArrayList<>();
            for (NamedFile f : files(list, format)) {
                Files.write(dir.resolve(f.name()), f.bytes());
                names.add(f.name());
            }
            return new Saved(dir.toString(), names);
        } catch (IOException e) {
            throw new IllegalStateException("저장 폴더에 쓰지 못했습니다(" + dir + "): " + e.getMessage(), e);
        }
    }

    /** 탐색기로 폴더를 연다(Windows 에서만). 열지 못해도 저장 결과에는 영향이 없다. */
    public boolean openFolder(String folder) {
        try {
            if (!System.getProperty("os.name", "").toLowerCase().contains("win")) return false;
            new ProcessBuilder("explorer.exe", folder).start();
            return true;
        } catch (IOException e) {
            return false;
        }
    }
}
