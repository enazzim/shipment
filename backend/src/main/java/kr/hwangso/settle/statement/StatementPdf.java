package kr.hwangso.settle.statement;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * 정산서를 A4 세로 PDF 로 그린다(회원 1명당 1쪽). PNG 는 이 PDF 쪽을 그림으로 바꿔 만들므로 두 결과의 모양이 항상 같다.
 * 출고처가 많거나 비고가 길어도 한 쪽에 들어가도록 글자·줄 높이를 줄인다.
 */
public final class StatementPdf {

    private static final float W = PDRectangle.A4.getWidth(), H = PDRectangle.A4.getHeight();
    private static final float LEFT = 42, WIDTH = W - 84;
    private static final float[] COLS = {82, 72, 82, 104, WIDTH - 340};   // 출고처·박스·시세·금액·비고
    private static final float TOP = H - 150, BOTTOM = 56;

    private final PDDocument doc;
    private final PDFont font, bold;

    private StatementPdf(PDDocument doc) throws IOException {
        this.doc = doc;
        File regular = StatementFonts.regular(), bd = StatementFonts.bold();
        this.font = PDType0Font.load(doc, regular);
        this.bold = bd.equals(regular) ? font : PDType0Font.load(doc, bd);
    }

    /** 정산서 여러 장을 한 PDF 로(장마다 한 쪽) */
    public static byte[] pdf(List<StatementData> list) {
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            StatementPdf p = new StatementPdf(doc);
            for (StatementData d : list) p.page(d);
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("PDF 를 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    /** PNG: 정산서마다 한 장. dpi 150 이면 약 1240×1754 로 휴대폰 카톡에서 읽기 좋다. */
    public static List<byte[]> png(List<StatementData> list, int dpi) {
        try (PDDocument doc = new PDDocument()) {
            StatementPdf p = new StatementPdf(doc);
            for (StatementData d : list) p.page(d);
            PDFRenderer r = new PDFRenderer(doc);
            List<byte[]> out = new ArrayList<>();
            for (int i = 0; i < list.size(); i++) {
                BufferedImage img = r.renderImageWithDPI(i, dpi, ImageType.RGB);
                try (ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    javax.imageio.ImageIO.write(img, "png", bos);
                    out.add(bos.toByteArray());
                }
            }
            return out;
        } catch (IOException e) {
            throw new IllegalStateException("이미지를 만들지 못했습니다: " + e.getMessage(), e);
        }
    }

    // ───── 한 쪽 그리기 ─────

    private enum Kind { HEAD, NORMAL, SUM, PAY }

    private record Row(String[] cells, Kind kind, boolean[] right) {}

    private void page(StatementData d) throws IOException {
        PDPage page = new PDPage(PDRectangle.A4);
        doc.addPage(page);

        List<Row> t1 = new ArrayList<>();
        t1.add(new Row(new String[]{"출고처", "박스", "시세", "금액", "비고"}, Kind.HEAD, new boolean[5]));
        for (var o : d.outlets())
            t1.add(new Row(new String[]{o.name(), won(o.boxes()), won(o.price()), won(o.amount()), nz(o.remark())}, Kind.NORMAL, RIGHT));
        t1.add(new Row(new String[]{"판매금액", won(d.totalBoxes()), "", won(d.salesAmount()), ""}, Kind.SUM, RIGHT));

        List<Row> t2 = new ArrayList<>();
        t2.add(new Row(new String[]{"공제", "수량", "단가", "금액", "비고"}, Kind.HEAD, new boolean[5]));
        for (var x : d.deductions())
            t2.add(new Row(new String[]{x.label(), won(x.qty()), won(x.unitPrice()), won(x.amount()), nz(x.remark())}, Kind.NORMAL, RIGHT));
        t2.add(new Row(new String[]{"공제계", "", "", won(d.deductionTotal()), ""}, Kind.SUM, RIGHT));
        t2.add(new Row(new String[]{"입금금액", "", "", won(d.payout()), d.carryOver() ? "다음 정산에서 차감" : ""}, Kind.PAY, RIGHT));

        // 한 쪽에 들어갈 때까지 글자·줄 높이를 줄인다
        float gap = 16, avail = TOP - BOTTOM - gap;
        float scale = 1f;
        List<List<float[]>> heights = null;
        for (int i = 0; i < 14; i++, scale -= 0.05f) {
            heights = List.of(measure(t1, scale), measure(t2, scale));
            if (sum(heights.get(0)) + sum(heights.get(1)) <= avail) break;
        }
        final float sc = Math.max(scale, 0.35f);

        try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
            // 제목·머리글
            cs.setNonStrokingColor(Color.BLACK);
            text(cs, bold, 24, W / 2 - width(bold, "정 산 서", 24) / 2, H - 70, "정 산 서");
            text(cs, bold, 13, LEFT, H - 108, "%d. %s".formatted(d.memberNo(), d.memberName()));
            String in = "입고일자 " + d.receiptDate(), st = "정산일자 " + d.settleDate();
            text(cs, bold, 12, W / 2 - width(bold, in, 12) / 2, H - 108, in);
            text(cs, bold, 12, LEFT + WIDTH - width(bold, st, 12), H - 108, st);
            if (d.intakeLine() != null) text(cs, font, 11, LEFT, H - 128, d.intakeLine());
            if (d.note() != null) {
                cs.setNonStrokingColor(new Color(0xC0, 0x1F, 0x1F));
                text(cs, bold, 11, LEFT, d.intakeLine() != null ? H - 142 : H - 128, d.note());
                cs.setNonStrokingColor(Color.BLACK);
            }

            float y = TOP;
            y = table(cs, t1, heights.get(0), y, sc) - gap;
            y = table(cs, t2, heights.get(1), y, sc);
            String iss = d.issuerName();
            text(cs, bold, 13, LEFT + WIDTH - width(bold, iss, 13), y - 24, iss);
        }
    }

    private static final boolean[] RIGHT = {false, true, true, true, false};

    private static float sum(List<float[]> hs) { float s = 0; for (float[] h : hs) s += h[0]; return s; }

    /** 각 줄의 {높이, 비고 글자 크기} */
    private List<float[]> measure(List<Row> rows, float scale) throws IOException {
        List<float[]> out = new ArrayList<>();
        float base = 24 * scale, rem = 9f * scale;
        for (Row r : rows) {
            int lines = wrap(r.cells()[4], remarkFont(r), rem, COLS[4] - 8).size();
            out.add(new float[]{Math.max(base, lines * rem * 1.25f + 6 * scale), rem});
        }
        return out;
    }

    private PDFont remarkFont(Row r) { return r.kind() == Kind.NORMAL ? font : bold; }

    /** 표를 그리고 표 아래 y 를 돌려준다 */
    private float table(PDPageContentStream cs, List<Row> rows, List<float[]> hs, float top, float scale) throws IOException {
        float y = top, fs = 11f * scale;
        for (int i = 0; i < rows.size(); i++) {
            Row r = rows.get(i);
            float h = hs.get(i)[0], rem = hs.get(i)[1];
            float x = LEFT;
            for (int c = 0; c < 5; c++) {
                // 칸 배경
                Color bg = switch (r.kind()) {
                    case HEAD -> new Color(0xEE, 0xEE, 0xEE);
                    case SUM -> new Color(0xF4, 0xF4, 0xF4);
                    case PAY -> new Color(0xE8, 0xF3, 0xEC);
                    default -> null;
                };
                if (bg != null) { cs.setNonStrokingColor(bg); cs.addRect(x, y - h, COLS[c], h); cs.fill(); }
                cs.setNonStrokingColor(Color.BLACK);
                cs.setStrokingColor(new Color(0x55, 0x55, 0x55));
                cs.setLineWidth(0.6f);
                cs.addRect(x, y - h, COLS[c], h);
                cs.stroke();

                String s = r.cells()[c];
                boolean first = c == 0, remark = c == 4 && r.kind() != Kind.HEAD;   // 머리글 '비고' 는 다른 머리글처럼 가운데
                PDFont f = (r.kind() != Kind.NORMAL || first) ? bold : font;
                float size = remark ? rem : (r.kind() == Kind.PAY ? fs * 1.15f : fs);
                if (!s.isEmpty()) {
                    if (remark) {
                        List<String> ls = wrap(s, f, size, COLS[c] - 8);
                        float lh = size * 1.25f;
                        float ty = y - (h - ls.size() * lh) / 2 - lh / 2 - size * 0.35f;   // 한 줄이면 다른 칸 글자와 같은 높이
                        for (String l : ls) { text(cs, f, size, x + 4, ty, l); ty -= lh; }
                    } else {
                        String safe = safe(f, s);
                        float tw = width(f, safe, size);
                        float tx = first || r.kind() == Kind.HEAD ? x + COLS[c] / 2 - tw / 2 : x + COLS[c] - 5 - tw;
                        text(cs, f, size, tx, y - h / 2 - size * 0.35f, safe);
                    }
                }
                x += COLS[c];
            }
            y -= h;
        }
        return y;
    }

    // ───── 글자 도우미 ─────

    /** 글꼴에 없는 글자는 ? 로 바꾼다(없는 글자를 그리려 하면 PDFBox 가 오류를 낸다) */
    private static String safe(PDFont f, String s) {
        StringBuilder b = new StringBuilder();
        s.codePoints().forEach(cp -> {
            try { f.getStringWidth(new String(Character.toChars(cp))); b.appendCodePoint(cp); }
            catch (Exception e) { b.append('?'); }
        });
        return b.toString();
    }

    private static float width(PDFont f, String s, float size) throws IOException {
        return f.getStringWidth(safe(f, s)) / 1000f * size;
    }

    /** 칸 너비에 맞춰 글자 단위로 줄을 나눈다(한글은 띄어쓰기가 없는 칸이 많다) */
    static List<String> wrap(String s, PDFont f, float size, float maxWidth) throws IOException {
        List<String> out = new ArrayList<>();
        if (s == null || s.isEmpty()) { out.add(""); return out; }
        StringBuilder cur = new StringBuilder();
        for (int cp : s.codePoints().toArray()) {
            String ch = safe(f, new String(Character.toChars(cp)));
            if (width(f, cur + ch, size) > maxWidth && cur.length() > 0) { out.add(cur.toString()); cur.setLength(0); }
            cur.append(ch);
        }
        out.add(cur.toString());
        return out;
    }

    private static void text(PDPageContentStream cs, PDFont f, float size, float x, float y, String s) throws IOException {
        cs.beginText();
        cs.setFont(f, size);
        cs.newLineAtOffset(x, y);
        cs.showText(safe(f, s));
        cs.endText();
    }

    private static String won(Long v) { return v == null ? "" : String.format("%,d", v); }

    private static String won(long v) { return String.format("%,d", v); }

    private static String nz(String s) { return s == null ? "" : s; }
}
