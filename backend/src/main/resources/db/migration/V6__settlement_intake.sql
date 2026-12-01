-- 정산서에 원물 입고(원물 콘티 → 선별·손실)를 싣기 위한 확정 시점 스냅샷.
-- 콘티당 박스 환산값이나 입고 기록이 나중에 바뀌어도 이미 확정한 정산서는 그대로 나온다.
--   raw_conti  : 원물 콘티 수(원물이 입력되지 않은 입고·이전 정산은 NULL → 정산서에 원물 줄 없음)
--   raw_boxes  : 그때의 환산 박스
--   loss_boxes : 선별 손실 박스
ALTER TABLE settlement ADD COLUMN raw_conti  INT    NULL;
ALTER TABLE settlement ADD COLUMN raw_boxes  BIGINT NULL;
ALTER TABLE settlement ADD COLUMN loss_boxes INT    NOT NULL DEFAULT 0;
