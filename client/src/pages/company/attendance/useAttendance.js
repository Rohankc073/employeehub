import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";

/** What a day is for one person: not employed, holiday, weekly off or a working day. */
export function dayKind(emp, day) {
  if (day.date < emp.employed_from || day.date > emp.employed_to) return "out";
  if (day.holiday) return "holiday";
  if (emp.off_days.includes(day.dow)) return "off";
  return "work";
}

export function recount(emp, days) {
  const s = { present: 0, absent: 0, half_day: 0, paid_leave: 0, unpaid_leave: 0, sick_leave: 0, week_off: 0, holiday: 0, unmarked: 0 };
  for (const d of days) {
    const kind = dayKind(emp, d);
    if (kind === "out") continue;
    const mark = emp.marks[d.date];
    if (mark) s[mark.status]++;
    else if (kind === "holiday") s.holiday++;
    else if (kind === "off") s.week_off++;
    else s.unmarked++;
  }
  return s;
}

/** A month of attendance, plus a save that updates the screen straight away. */
export function useAttendanceMonth(companyId, month) {
  const qc = useQueryClient();
  const key = ["attendance", companyId, month];

  const query = useQuery({
    queryKey: key,
    queryFn: () => api.get(`/companies/${companyId}/attendance`, { query: { month } }),
    select: (r) => r.data,
  });

  const save = useMutation({
    mutationFn: (entries) => api.put(`/companies/${companyId}/attendance`, { entries }),
    onMutate: async (entries) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData(key);
      qc.setQueryData(key, (old) => {
        if (!old) return old;
        const byEmp = new Map();
        for (const e of entries) byEmp.set(e.employee_id, [...(byEmp.get(e.employee_id) ?? []), e]);
        return {
          ...old,
          data: {
            ...old.data,
            employees: old.data.employees.map((emp) => {
              const mine = byEmp.get(emp.id);
              if (!mine) return emp;
              const marks = { ...emp.marks };
              for (const e of mine) {
                if (e.status) marks[e.date] = { status: e.status, note: null };
                else delete marks[e.date];
              }
              return { ...emp, marks };
            }),
          },
        };
      });
      return { prev };
    },
    onError: (err, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev);
      toast.error(err.message);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: key });
      qc.invalidateQueries({ queryKey: ["payroll", companyId, month] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  return { query, data: query.data, save };
}
