package kr.hwangso.settle.ledger;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

/**
 * 영수증 사진 처리(DB 없이 테스트 가능): 휴대폰 사진의 회전 정보(EXIF)를 반영해 바로 세우고,
 * 긴 변 1,600px 이하의 JPEG 와 긴 변 320px 이하의 목록용 JPEG 로 줄인다.
 */
public final class ReceiptImages {

    public static final int MAX_SIDE = 1600, THUMB_SIDE = 320;
    public static final long MAX_UPLOAD_BYTES = 25L * 1024 * 1024;
    public static final int MAX_PER_ENTRY = 10;

    private ReceiptImages() {}

    public record Processed(byte[] jpeg, byte[] thumb, int width, int height) {}

    /** 사진을 읽을 수 없으면(JPG·PNG·GIF·BMP 가 아니면) 안내 문구와 함께 IllegalArgumentException */
    public static Processed process(byte[] raw, String fileName) {
        String name = fileName == null || fileName.isBlank() ? "사진" : fileName;
        if (raw == null || raw.length == 0) throw new IllegalArgumentException(name + ": 비어 있는 파일입니다");
        if (raw.length > MAX_UPLOAD_BYTES) throw new IllegalArgumentException(name + ": 파일이 너무 큽니다(25MB 이하)");
        BufferedImage img;
        try {
            img = ImageIO.read(new ByteArrayInputStream(raw));
        } catch (IOException | RuntimeException e) {
            img = null;
        }
        if (img == null) throw new IllegalArgumentException(name + ": 사진을 읽을 수 없습니다. JPG·PNG 사진만 올릴 수 있습니다(아이폰 HEIC 는 JPG 로 바꿔 주세요)");
        BufferedImage upright = orient(img, exifOrientation(raw));
        BufferedImage main = fit(upright, MAX_SIDE);
        BufferedImage small = fit(upright, THUMB_SIDE);
        try {
            return new Processed(jpeg(main, 0.85f), jpeg(small, 0.8f), main.getWidth(), main.getHeight());
        } catch (IOException e) {
            throw new IllegalStateException(name + ": 사진을 줄이지 못했습니다", e);
        }
    }

    /** EXIF 회전 값(1~8). 없거나 읽을 수 없으면 1(그대로) */
    public static int exifOrientation(byte[] b) {
        try {
            if (b.length < 4 || (b[0] & 0xFF) != 0xFF || (b[1] & 0xFF) != 0xD8) return 1;
            int p = 2;
            while (p + 4 <= b.length) {
                if ((b[p] & 0xFF) != 0xFF) break;
                int marker = b[p + 1] & 0xFF;
                if (marker == 0xD9 || marker == 0xDA) break;
                int len = ((b[p + 2] & 0xFF) << 8) | (b[p + 3] & 0xFF);
                if (marker == 0xE1 && len >= 16 && b[p + 4] == 'E' && b[p + 5] == 'x' && b[p + 6] == 'i' && b[p + 7] == 'f') {
                    return tiffOrientation(b, p + 10, Math.min(b.length, p + 2 + len));
                }
                p += 2 + len;
            }
        } catch (RuntimeException e) { /* 깨진 EXIF 는 무시 */ }
        return 1;
    }

    private static int tiffOrientation(byte[] b, int start, int end) {
        if (start + 8 > end) return 1;
        boolean le = b[start] == 'I' && b[start + 1] == 'I';
        if (!le && !(b[start] == 'M' && b[start + 1] == 'M')) return 1;
        int ifd = start + (int) u32(b, start + 4, le);
        if (ifd < start || ifd + 2 > end) return 1;
        int n = u16(b, ifd, le);
        for (int i = 0; i < n; i++) {
            int e = ifd + 2 + i * 12;
            if (e + 12 > end) break;
            if (u16(b, e, le) == 0x0112) {
                int v = u16(b, e + 8, le);
                return v >= 1 && v <= 8 ? v : 1;
            }
        }
        return 1;
    }

    private static int u16(byte[] b, int p, boolean le) {
        return le ? ((b[p + 1] & 0xFF) << 8) | (b[p] & 0xFF) : ((b[p] & 0xFF) << 8) | (b[p + 1] & 0xFF);
    }

    private static long u32(byte[] b, int p, boolean le) {
        long r = 0;
        for (int i = 0; i < 4; i++) r = (r << 8) | (b[le ? p + 3 - i : p + i] & 0xFFL);
        return r;
    }

    /** EXIF 회전 값에 맞춰 바로 세운 그림(흰 바탕 RGB) */
    static BufferedImage orient(BufferedImage src, int o) {
        int w = src.getWidth(), h = src.getHeight();
        boolean swap = o >= 5;
        AffineTransform t = switch (o) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, w, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, w, h);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, h);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, h, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, h, w);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, w);
            default -> new AffineTransform();
        };
        BufferedImage dst = new BufferedImage(swap ? h : w, swap ? w : h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = dst.createGraphics();
        g.setColor(Color.WHITE);
        g.fillRect(0, 0, dst.getWidth(), dst.getHeight());
        g.drawImage(src, t, null);
        g.dispose();
        return dst;
    }

    /** 긴 변이 side 를 넘으면 비율을 지켜 줄인다(작은 사진은 그대로) */
    static BufferedImage fit(BufferedImage src, int side) {
        int w = src.getWidth(), h = src.getHeight();
        double k = Math.min(1.0, (double) side / Math.max(w, h));
        if (k >= 1.0) return src;
        int nw = Math.max(1, (int) Math.round(w * k)), nh = Math.max(1, (int) Math.round(h * k));
        BufferedImage dst = new BufferedImage(nw, nh, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = dst.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.drawImage(src, 0, 0, nw, nh, null);
        g.dispose();
        return dst;
    }

    private static byte[] jpeg(BufferedImage img, float quality) throws IOException {
        ImageWriter w = ImageIO.getImageWritersByFormatName("jpeg").next();
        try (ByteArrayOutputStream out = new ByteArrayOutputStream(); MemoryCacheImageOutputStream ios = new MemoryCacheImageOutputStream(out)) {
            ImageWriteParam p = w.getDefaultWriteParam();
            p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            p.setCompressionQuality(quality);
            w.setOutput(ios);
            w.write(null, new IIOImage(img, null, null), p);
            ios.flush();
            return out.toByteArray();
        } finally {
            w.dispose();
        }
    }
}
