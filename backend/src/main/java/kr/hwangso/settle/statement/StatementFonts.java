package kr.hwangso.settle.statement;

import java.io.File;
import java.util.List;

/** 정산서 PDF 에 넣을 한글 글꼴을 찾는다. 설치 PC(Windows)에는 맑은 고딕이 있다. 다른 글꼴을 쓰려면 -Dhwangso.font=경로 */
final class StatementFonts {

    private StatementFonts() {}

    private static final List<String> REGULAR = List.of(
            "C:/Windows/Fonts/malgun.ttf", "C:/Windows/Fonts/NanumGothic.ttf",
            "/usr/share/fonts/truetype/nanum/NanumGothic.ttf", "/usr/share/fonts/nanum/NanumGothic.ttf");
    private static final List<String> BOLD = List.of(
            "C:/Windows/Fonts/malgunbd.ttf", "C:/Windows/Fonts/NanumGothicBold.ttf",
            "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf", "/usr/share/fonts/nanum/NanumGothicBold.ttf");

    static File regular() {
        String custom = System.getProperty("hwangso.font");
        if (custom != null && new File(custom).isFile()) return new File(custom);
        for (String p : REGULAR) if (new File(p).isFile()) return new File(p);
        throw new IllegalStateException("정산서에 쓸 한글 글꼴을 찾지 못했습니다. 맑은 고딕(malgun.ttf)이 있는지 확인하거나 -Dhwangso.font=글꼴경로 로 지정해 주세요.");
    }

    /** 굵은 글꼴이 없으면 보통 글꼴로 대신한다 */
    static File bold() {
        for (String p : BOLD) if (new File(p).isFile()) return new File(p);
        return regular();
    }

    static boolean available() {
        try { regular(); return true; } catch (IllegalStateException e) { return false; }
    }
}
