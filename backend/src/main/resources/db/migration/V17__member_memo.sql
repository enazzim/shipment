-- 회원 비고(가입 때 남기는 메모: 특이사항 등). 정산서에는 나오지 않는다.
ALTER TABLE member ADD COLUMN memo VARCHAR(500) NULL;
