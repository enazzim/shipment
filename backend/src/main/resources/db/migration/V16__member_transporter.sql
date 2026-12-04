-- v1.6: 운송비는 운송을 맡은 '회원'이 받는다. 회원에 운송 담당 표시를 둔다.
ALTER TABLE member ADD COLUMN transporter BOOLEAN NOT NULL DEFAULT FALSE;

-- 기존에 운송자 이름으로 입력돼 있던 값이 같은 이름의 회원이면 그 회원을 운송 담당으로 표시한다.
UPDATE member SET transporter = TRUE
 WHERE name IN (SELECT t.n FROM (SELECT DISTINCT transporter_name AS n FROM member WHERE transporter_name IS NOT NULL) t);
