-- 공판장 표시 순서(반장님이 ▲▼ 로 정한다). 처음에는 등록 순서 그대로.
ALTER TABLE market ADD COLUMN sort_order INT NOT NULL DEFAULT 0;
UPDATE market SET sort_order = id;
