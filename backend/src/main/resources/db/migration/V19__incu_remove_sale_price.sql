-- v1.7: 인큐는 판매 단가를 따로 두지 않는다. 회원이 낼 금액 = 수량 × 출고일의 매입 단가(차익 없음).
-- 이미 내준 출고 기록(material_issue)의 단가·금액은 그대로 남는다.
ALTER TABLE material_price DROP COLUMN sale_price;
