-- 계획서 v1.4: 원물 입고는 기록하지 않는다(선별 = 입고, 입고일 = 선별일).
-- v1.3 에서 추가한 원물 콘티·손실·정산서 원물 스냅샷과 관련 설정을 없앤다.
ALTER TABLE receipt DROP COLUMN raw_conti;
ALTER TABLE receipt DROP COLUMN loss_boxes;
ALTER TABLE settlement DROP COLUMN raw_conti;
ALTER TABLE settlement DROP COLUMN raw_boxes;
ALTER TABLE settlement DROP COLUMN loss_boxes;
-- 평균 시세는 정산 기간 전체로 내므로 '입고일부터 며칠' 설정도 쓰지 않는다.
DELETE FROM app_setting WHERE setting_key IN ('raw.conti.boxes', 'avgprice.window.days');
