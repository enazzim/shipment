-- 계획서 v1.5 인큐 공제: 회원이 가져간 인큐 수량만 관리하고, 정산 때 '정산 기간에 낸 애호박 개수(= 쓴 인큐 장수)'만큼
-- 장당 단가(박스 단가 ÷ 매수)로 기타 공제한다. 어느 출고분에서 몇 장을 공제했는지 기록해 잔량을 센다.
--   남은 장수 = 출고 박스 × 매수 − 확정된 정산에서 공제한 장수
CREATE TABLE incu_deduction (
    settlement_id BIGINT NOT NULL,
    issue_id      BIGINT NOT NULL,
    sheets        INT    NOT NULL,
    PRIMARY KEY (settlement_id, issue_id),
    CONSTRAINT fk_idd_settlement FOREIGN KEY (settlement_id) REFERENCES settlement(id) ON DELETE CASCADE,
    CONSTRAINT fk_idd_issue FOREIGN KEY (issue_id) REFERENCES material_issue(id)
);
CREATE INDEX ix_idd_issue ON incu_deduction(issue_id);
