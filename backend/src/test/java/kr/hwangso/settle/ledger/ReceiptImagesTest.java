package kr.hwangso.settle.ledger;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;

import static org.junit.jupiter.api.Assertions.*;

class ReceiptImagesTest {

    /** w×h 그림: 왼쪽 절반 빨강, 오른쪽 절반 파랑 */
    private static byte[] encode(int w, int h, String format) throws Exception {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        g.setColor(Color.RED); g.fillRect(0, 0, w / 2, h);
        g.setColor(Color.BLUE); g.fillRect(w / 2, 0, w - w / 2, h);
        g.dispose();
        try (var out = new ByteArrayOutputStream()) { ImageIO.write(img, format, out); return out.toByteArray(); }
    }

    /** JPEG 맨 앞(SOI 바로 뒤)에 EXIF 회전 정보를 끼워 넣는다 */
    private static byte[] withOrientation(byte[] jpeg, int o, boolean littleEndian) {
        byte[] t = littleEndian
                ? new byte[]{'I', 'I', 0x2A, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, (byte) o, 0, 0, 0, 0, 0, 0, 0}
                : new byte[]{'M', 'M', 0, 0x2A, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, (byte) o, 0, 0, 0, 0, 0, 0};
        int len = 2 + 6 + t.length;
        var out = new ByteArrayOutputStream();
        out.write(0xFF); out.write(0xD8);
        out.write(0xFF); out.write(0xE1); out.write(len >> 8); out.write(len & 0xFF);
        out.writeBytes(new byte[]{'E', 'x', 'i', 'f', 0, 0});
        out.writeBytes(t);
        out.write(jpeg, 2, jpeg.length - 2);
        return out.toByteArray();
    }

    private static BufferedImage read(byte[] b) throws Exception { return ImageIO.read(new ByteArrayInputStream(b)); }

    @Test
    @DisplayName("큰 사진은 긴 변 1,600px 이하 JPEG 와 320px 이하 작은 사진으로 줄인다")
    void resizes() throws Exception {
        var p = ReceiptImages.process(encode(4000, 3000, "jpeg"), "영수증.jpg");
        assertEquals(1600, p.width());
        assertEquals(1200, p.height());
        assertEquals(1600, read(p.jpeg()).getWidth());
        var t = read(p.thumb());
        assertEquals(320, t.getWidth());
        assertEquals(240, t.getHeight());
        assertTrue(p.jpeg().length < 400_000, "줄인 사진은 용량이 작다: " + p.jpeg().length);
    }

    @Test
    @DisplayName("작은 사진은 키우지 않고, PNG 도 JPEG 로 바꿔 저장")
    void keepsSmallAndConvertsPng() throws Exception {
        var p = ReceiptImages.process(encode(300, 200, "png"), "a.png");
        assertEquals(300, p.width());
        assertEquals(200, p.height());
        assertNotNull(read(p.jpeg()));
        assertEquals(0xFF, p.jpeg()[0] & 0xFF);   // JPEG 시작(FFD8)
        assertEquals(0xD8, p.jpeg()[1] & 0xFF);
    }

    @Test
    @DisplayName("휴대폰 사진의 회전 정보(EXIF 6 = 시계 방향 90도)를 반영해 바로 세운다")
    void appliesExifRotation() throws Exception {
        byte[] src = withOrientation(encode(200, 100, "jpeg"), 6, false);
        assertEquals(6, ReceiptImages.exifOrientation(src));
        var p = ReceiptImages.process(src, "phone.jpg");
        assertEquals(100, p.width());   // 가로·세로가 바뀐다
        assertEquals(200, p.height());
        BufferedImage out = read(p.jpeg());
        // 원본 왼쪽(빨강)이 시계 방향 90도 돌면 위쪽, 오른쪽(파랑)은 아래쪽
        Color top = new Color(out.getRGB(50, 20)), bottom = new Color(out.getRGB(50, 180));
        assertTrue(top.getRed() > 150 && top.getBlue() < 100, "위쪽은 빨강: " + top);
        assertTrue(bottom.getBlue() > 150 && bottom.getRed() < 100, "아래쪽은 파랑: " + bottom);
    }

    @Test
    @DisplayName("EXIF 회전: 값 1~8, 리틀·빅 엔디안, 없으면 1")
    void exifParsing() throws Exception {
        byte[] plain = encode(40, 20, "jpeg");
        assertEquals(1, ReceiptImages.exifOrientation(plain));
        for (int o = 1; o <= 8; o++) {
            assertEquals(o, ReceiptImages.exifOrientation(withOrientation(plain, o, false)), "빅 엔디안 " + o);
            assertEquals(o, ReceiptImages.exifOrientation(withOrientation(plain, o, true)), "리틀 엔디안 " + o);
        }
        assertEquals(1, ReceiptImages.exifOrientation(new byte[]{1, 2, 3}));
        assertEquals(1, ReceiptImages.exifOrientation(withOrientation(plain, 9, false)), "범위 밖은 그대로");
        // 모든 회전 값에서 처리 결과가 깨지지 않고, 5~8 은 가로·세로가 바뀐다
        for (int o = 1; o <= 8; o++) {
            var p = ReceiptImages.process(withOrientation(plain, o, false), "x.jpg");
            assertEquals(o >= 5 ? 20 : 40, p.width(), "회전 " + o);
            assertEquals(o >= 5 ? 40 : 20, p.height(), "회전 " + o);
        }
    }

    @Test
    @DisplayName("사진이 아니거나 비어 있으면 파일 이름과 함께 안내")
    void rejectsNonImages() {
        var e1 = assertThrows(IllegalArgumentException.class, () -> ReceiptImages.process("텍스트 파일".getBytes(), "메모.txt"));
        assertTrue(e1.getMessage().contains("메모.txt") && e1.getMessage().contains("JPG"));
        assertThrows(IllegalArgumentException.class, () -> ReceiptImages.process(new byte[0], "빈파일.jpg"));
        assertThrows(IllegalArgumentException.class, () -> ReceiptImages.process(null, null));
    }
}
