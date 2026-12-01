package kr.hwangso.settle;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class HwangsoSettleApplication {
    public static void main(String[] args) {
        SpringApplication.run(HwangsoSettleApplication.class, args);
    }
}
