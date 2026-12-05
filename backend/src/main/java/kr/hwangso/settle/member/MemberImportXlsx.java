package kr.hwangso.settle.member;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;

/** 회원 명단 일괄 등록용 엑셀 양식(1시트: 빈 명단, 2시트: 작성 방법). 예시 줄은 넣지 않는다(그대로 올려도 가짜 회원이 생기지 않게). */
public final class MemberImportXlsx {

    private MemberImportXlsx() {}

    public static byte[] template() {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("회원명단");
            Font bold = wb.createFont(); bold.setBold(true);
            CellStyle head = wb.createCellStyle();
            head.setFont(bold);
            head.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            head.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            head.setAlignment(HorizontalAlignment.CENTER);
            CellStyle textSt = wb.createCellStyle();
            textSt.setDataFormat(wb.createDataFormat().getFormat("@"));     // 앞자리 0(연락처·계좌번호)이 지워지지 않게 글자 칸으로
            CellStyle dateSt = wb.createCellStyle();
            dateSt.setDataFormat(wb.createDataFormat().getFormat("yyyy-mm-dd"));

            Row h = sh.createRow(0);
            List<String> heads = MemberImport.HEADERS;
            for (int i = 0; i < heads.size(); i++) {
                Cell c = h.createCell(i);
                c.setCellValue(heads.get(i));
                c.setCellStyle(head);
                sh.setColumnWidth(i, switch (heads.get(i)) {
                    case "주소", "비고" -> 14000;
                    case "계좌번호", "연락처", "운송 담당 회원", "농작물 종류", "주민등록번호" -> 5200;
                    default -> 3200;
                });
                switch (heads.get(i)) {
                    case "농장번호", "계좌번호", "연락처", "은행", "운송 담당 회원", "비고", "주민등록번호" -> sh.setDefaultColumnStyle(i, textSt);
                    case "가입일" -> sh.setDefaultColumnStyle(i, dateSt);
                    default -> { }
                }
            }
            sh.createFreezePane(0, 1);

            Sheet guide = wb.createSheet("작성 방법");
            String[] lines = {
                    "회원 명단 일괄 등록 양식",
                    "",
                    "1. '회원명단' 시트의 첫 줄(열 이름)은 지우거나 바꾸지 마세요. 2번째 줄부터 회원을 한 줄에 한 명씩 적습니다.",
                    "2. 위에서 아래 순서가 그대로 회원 순서(정산서·목록 순서)가 됩니다. 나중에 프로그램에서 ▲▼ 로 바꿀 수 있습니다.",
                    "3. 이름만 꼭 적으면 됩니다. 나머지 칸은 비워 둬도 됩니다.",
                    "",
                    "칸 설명",
                    "- 회원번호: 비우면 쓰지 않은 번호를 순서대로 붙입니다. 이미 쓰는 번호나 명단 안에서 겹치는 번호는 오류입니다.",
                    "- 이름: 필수. 동명이인은 그대로 등록됩니다(경고만 나옵니다).",
                    "- 주민등록번호: 적은 그대로 저장합니다(형식·하이픈은 검사하지 않습니다). 글자 칸이라 앞자리 0이 지워지지 않습니다. 화면 목록에는 앞 8글자만 보이게 가려서 나옵니다.",
                    "- 평수: 숫자만.",
                    "- 가입일: 2026-10-01 처럼. 비우면 올릴 때 정한 '기본 가입일'이 들어갑니다.",
                    "- 운송 이용: 농가→선별장 운송을 이용하면 O, 아니면 X(비우면 X).",
                    "- 운송 담당 회원: 운송 이용이 O인 회원의 운송을 맡는 회원 이름(운송비를 받는 회원). 이 명단에 있는 이름이어야 하고, 그 회원은 자동으로 '운송 담당'이 됩니다. 담당이 한 명뿐이면 비워도 됩니다.",
                    "- 비고: 맨 끝 칸. 특이사항을 자유롭게(500자 이하). 정산서에는 나오지 않습니다.",
                    "",
                    "올리기 전에 미리보기에서 줄별 오류를 확인할 수 있고, 오류가 없는 줄만 등록됩니다.",
                    "입회비는 이 명단에서 받지 않고, 모두 기본 500,000원으로 회원 정보에만 저장합니다(법인통장 장부에는 기록하지 않음). 다르면 올린 뒤 회원 수정에서 고칩니다. 회비는 올릴 때 정한 달부터 공제합니다.",
            };
            for (int i = 0; i < lines.length; i++) guide.createRow(i).createCell(0).setCellValue(lines[i]);
            guide.setColumnWidth(0, 30000);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
