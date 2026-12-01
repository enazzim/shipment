package kr.hwangso.settle.master;

import kr.hwangso.settle.domain.settlement.OutletGroup;

public record Outlet(long id, String code, String name, OutletGroup group, int boxesPerUnit,
                     String unitLabel, String sizeNote, int sortOrder, boolean active) {
}
