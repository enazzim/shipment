package kr.hwangso.settle.member;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/members")
public class MemberController {

    private final MemberRepository repo;
    private final MemberService service;

    public MemberController(MemberRepository repo, MemberService service) {
        this.repo = repo;
        this.service = service;
    }

    @GetMapping
    public List<Member> list(@RequestParam(defaultValue = "false") boolean includeWithdrawn) {
        return repo.findAll(includeWithdrawn).stream().map(MemberController::masked).toList();
    }

    /** 목록·조회로는 주민등록번호를 가려서(000000-1******) 내보낸다 */
    private static Member masked(Member m) {
        return m.withRrn(MemberRules.mask(m.rrn()));
    }

    /** 신규 등록 화면이 채워 줄 번호·표시 순서 제안값 */
    @GetMapping("/next")
    public Map<String, Integer> next() {
        return Map.of("memberNo", repo.nextMemberNo(), "sortOrder", repo.nextSortOrder());
    }

    @GetMapping("/{id}")
    public Member get(@PathVariable long id) {
        return masked(repo.findById(id).orElseThrow(() -> new IllegalArgumentException("회원을 찾을 수 없습니다: " + id)));
    }

    /** 주민등록번호 전체. 회원 수정 화면에서 '전체 보기'를 눌렀을 때만 쓴다(변경 이력에 조회 기록이 남는다) */
    @GetMapping("/{id}/rrn")
    public Map<String, String> rrn(@PathVariable long id) {
        String v = service.viewRrn(id);
        Map<String, String> out = new java.util.HashMap<>();
        out.put("rrn", v);
        return out;
    }

    @GetMapping("/{id}/history")
    public List<MemberRepository.History> history(@PathVariable long id) {
        return repo.history(id);
    }

    @PostMapping
    public Map<String, Long> create(@RequestBody Member m) {
        return Map.of("id", service.register(m));
    }

    @PutMapping("/{id}")
    public void update(@PathVariable long id, @RequestBody Member m) {
        service.update(id, m);
    }

    /** 회원 순서(정산서·목록 순서)를 한 칸 위/아래로 옮긴다. 반장님이 지정한다(v1.6). 탈퇴 회원은 includeWithdrawn 일 때만 건너뛰지 않는다 */
    @PostMapping("/{id}/move")
    public void move(@PathVariable long id, @RequestParam String dir, @RequestParam(defaultValue = "false") boolean includeWithdrawn) {
        service.move(id, dir, includeWithdrawn);
    }

    @GetMapping("/{id}/withdraw-check")
    public MemberService.WithdrawCheck withdrawCheck(
            @PathVariable long id,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate at) {
        return service.withdrawCheck(id, at != null ? at : LocalDate.now());
    }

    public record StatusChange(@DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate at, String reason, boolean force) {}

    @PostMapping("/{id}/withdraw")
    public void withdraw(@PathVariable long id, @RequestBody StatusChange req) {
        service.withdraw(id, req.at() != null ? req.at() : LocalDate.now(), req.reason(), req.force());
    }

    @PostMapping("/{id}/rejoin")
    public void rejoin(@PathVariable long id, @RequestBody StatusChange req) {
        service.rejoin(id, req.at() != null ? req.at() : LocalDate.now(), req.reason());
    }
}
