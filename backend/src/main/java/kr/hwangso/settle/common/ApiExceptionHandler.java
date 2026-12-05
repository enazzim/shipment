package kr.hwangso.settle.common;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

/** 입력 오류는 400 으로, 메시지는 화면에 그대로 보여 줄 수 있는 한국어로. */
@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    public ProblemDetail badRequest(RuntimeException e) {
        ProblemDetail pd = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
        pd.setTitle("입력 확인 필요");
        pd.setDetail(e.getMessage());
        return pd;
    }

    /** JSON 형식이 틀렸거나 숫자 칸에 글자가 들어온 경우. 메시지 없이 400 만 나가면 화면에서 원인을 알 수 없다. */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ProblemDetail unreadable(HttpMessageNotReadableException e) {
        ProblemDetail pd = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
        pd.setTitle("입력 확인 필요");
        pd.setDetail("요청 내용을 읽을 수 없습니다. 숫자·날짜 칸의 형식을 확인해 주세요.");
        return pd;
    }

    /** 사진·문서 파일이 너무 클 때 */
    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ProblemDetail tooLarge(MaxUploadSizeExceededException e) {
        ProblemDetail pd = ProblemDetail.forStatus(HttpStatus.BAD_REQUEST);
        pd.setTitle("입력 확인 필요");
        pd.setDetail("파일이 너무 큽니다. 한 개는 25MB 이하로, 한 번에 올리는 파일은 모두 합쳐 120MB 이하로 올려 주세요.");
        return pd;
    }
}
