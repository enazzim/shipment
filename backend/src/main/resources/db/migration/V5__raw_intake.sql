-- 계획서 v1.3: 원물 입고(선별 전) 기록.
-- 회원이 콘티에 담아 온 원물 콘티 수와 선별 손실(폐기·불량) 박스 수를 입고 건(receipt)에 함께 둔다.
--   raw_conti  : 원물 콘티 수. 환산 박스 = raw_conti × app_setting 'raw.conti.boxes'(기본 2: 콘티 1개 = 종이박스 2박스)
--   loss_boxes : 선별 손실 박스(환산 박스 단위). 선별비 대상이 아니다.
--   memo       : 비고(잔량·"박스가 모자라 누구에게 받았다" 등). 기존 컬럼을 그대로 쓴다.
-- 원물만 있고 receipt_line 이 없는 입고 = '선별 대기'.
ALTER TABLE receipt ADD COLUMN raw_conti  INT NOT NULL DEFAULT 0;
ALTER TABLE receipt ADD COLUMN loss_boxes INT NOT NULL DEFAULT 0;

INSERT INTO app_setting (setting_key, setting_value) VALUES ('raw.conti.boxes', '2');
