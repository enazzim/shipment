package kr.hwangso.settle.shipment;

import kr.hwangso.settle.analysis.AnalysisXlsx;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** 출하 콘티 내역·쿠팡 미지급 현황을 엑셀로. 숫자는 숫자 칸으로 넣는다(예상 금액을 알 수 없으면 빈칸). */
public final class ShipmentXlsx {

    private ShipmentXlsx() {}

    private static String statusText(String status) {
        if (status == null) return "농협 직입금";
        return switch (status) {
            case ShipmentRules.PAID -> "지급 완료";
            case ShipmentRules.UNPAID -> "미지급";
            default -> "정산됨(입금 기록 없음)";
        };
    }

    /** 출하 내역: 줄마다 출하일·출고처·회원·콘티·환산 박스·쿠팡 입금 상태·예상 금액. 마지막 줄은 콘티·박스 합계 */
    public static byte[] lines(List<ShipmentService.Line> lines, LocalDate from, LocalDate to) {
        List<Object[]> rows = new ArrayList<>();
        long conti = 0, boxes = 0;
        for (var l : lines) {
            rows.add(new Object[]{l.shipDate().toString(), l.outletName(), l.memberNo() + "번 " + l.memberName(), l.conti(), l.boxes(), statusText(l.status()), l.expectedAmount()});
            conti += l.conti(); boxes += l.boxes();
        }
        rows.add(new Object[]{"합계", "", "", conti, boxes, "", null});
        return AnalysisXlsx.table("출하 내역", "출하 콘티 내역", "%s ~ %s".formatted(from, to),
                List.of("출하일", "출고처", "회원", "콘티", "환산 박스", "쿠팡 입금", "예상 금액"), rows, true);
    }

    /** 쿠팡 미지급 현황: 미지급 줄만, 경과일 포함. 마지막 줄은 콘티·예상 금액 합계(시세 없는 줄이 있으면 금액 합계는 빈칸) */
    public static byte[] unpaid(List<ShipmentService.Line> lines, LocalDate from, LocalDate to) {
        List<Object[]> rows = new ArrayList<>();
        long conti = 0, sum = 0;
        boolean unknown = false;
        for (var l : lines) {
            if (!ShipmentRules.UNPAID.equals(l.status())) continue;
            rows.add(new Object[]{l.shipDate().toString(), l.outletName(), l.memberNo() + "번 " + l.memberName(), l.conti(), l.expectedAmount(), l.elapsedDays()});
            conti += l.conti();
            if (l.expectedAmount() == null) unknown = true; else sum += l.expectedAmount();
        }
        rows.add(new Object[]{"합계", "", "", conti, unknown ? null : (Object) sum, null});
        return AnalysisXlsx.table("쿠팡 미지급", "쿠팡 미지급 현황", "%s ~ %s".formatted(from, to),
                List.of("출하일", "출고처", "회원", "미지급 콘티", "예상 금액", "경과일"), rows, true);
    }
}
