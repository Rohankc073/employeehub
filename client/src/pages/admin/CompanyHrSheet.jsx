import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Check, Search, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors, zodResolver } from "@/lib/form";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/ListControls";
import { Sheet } from "@/components/ui/Sheet";
import { PageLoader, ErrorState } from "@/components/ui/States";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { PASSWORD_HINT, PasswordWithGenerate, generatePassword, password } from "./HrAccountForms";
import { accessConfirmOptions } from "./accessConfirm";

const newHrSchema = z.object({
  name: z.string().trim().min(2, "Enter the person's name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  phone: z.string().trim().max(30),
  password,
});

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Choose who manages a company: tick HRs who already exist (shared across companies)
 * or create a new HR account straight into this company.
 */
export function CompanyHrSheet({ company, justCreated = false, onClose }) {
  const open = Boolean(company);
  const qc = useQueryClient();
  const [mode, setMode] = useState("existing");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState([]);
  const [initial, setInitial] = useState([]);

  const all = useQuery({
    queryKey: ["hr-accounts", { all: true }],
    queryFn: () => api.get("/hr-accounts", { query: { status: "all", pageSize: 100, sort: "name" } }),
    enabled: open,
  });
  const linked = useQuery({
    queryKey: ["company-hrs", company?.id],
    queryFn: () => api.get(`/companies/${company.id}/hr-accounts`),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setMode("existing");
    setFilter("");
  }, [open, company?.id]);

  // Load the saved ticks once per opening, so a refetch never wipes unsaved ticks.
  const loadedFor = useRef(null);
  useEffect(() => {
    if (!open) loadedFor.current = null;
    if (!open || !linked.data || loadedFor.current === company.id) return;
    loadedFor.current = company.id;
    const ids = linked.data.data.map((u) => u.id);
    setSelected(ids);
    setInitial(ids);
  }, [open, company?.id, linked.data]);

  const accounts = all.data?.data ?? [];
  useEffect(() => {
    // Nobody to pick from yet: go straight to creating one.
    if (open && all.isSuccess && accounts.length === 0) setMode("new");
  }, [open, all.isSuccess, accounts.length]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? accounts.filter((a) => `${a.name} ${a.email}`.toLowerCase().includes(f)) : accounts;
  }, [accounts, filter]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["hr-accounts"] });
    qc.invalidateQueries({ queryKey: ["company-hrs", company?.id] });
    qc.invalidateQueries({ queryKey: ["companies"] });
  };

  const save = useMutation({
    mutationFn: () => api.put(`/companies/${company.id}/hr-accounts`, { userIds: selected }),
    onSuccess: ({ data }) => {
      toast.success(
        data.length === 0
          ? `No HR manages ${company.name} now`
          : `${data.map((u) => u.name).join(", ")} ${data.length === 1 ? "manages" : "manage"} ${company.name}`
      );
      refresh();
      onClose();
    },
    onError: (err) => toast.error(err.message),
  });

  // ---- create new ----
  const form = useForm({ resolver: zodResolver(newHrSchema) });
  const { register, handleSubmit, reset, setValue, getValues, setError, formState } = form;
  useEffect(() => {
    if (open && mode === "new") reset({ name: "", email: "", phone: "", password: generatePassword() });
  }, [open, mode, reset]);

  const create = useMutation({
    mutationFn: (values) => api.post("/hr-accounts", { ...values, companyIds: [company.id] }),
    onSuccess: ({ data }) => {
      toast.success(`${data.name} can now sign in and manage ${company.name}. Share the password with them securely.`);
      // The server already linked them; keep any unsaved ticks too.
      setSelected((s) => [...new Set([...s, data.id])]);
      setInitial((s) => [...new Set([...s, data.id])]);
      refresh();
      setMode("existing");
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return setError("email", { message: err.message });
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  // Nobody gains or loses access to a company without confirming exactly who and what.
  const confirm = useConfirm();
  const confirmAndSave = async () => {
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const entry = (id) => {
      const a = byId.get(id);
      return {
        who: a ? a.name : "An HR account",
        where: company.name,
        alsoManages: a ? a.companies.filter((c) => c.id !== company.id).map((c) => c.name) : [],
      };
    };
    const added = selected.filter((id) => !initial.includes(id)).map(entry);
    const removed = initial.filter((id) => !selected.includes(id)).map(entry);
    if (await confirm(accessConfirmOptions({ added, removed }))) save.mutate();
  };
  const confirmAndCreate = async (values) => {
    const ok = await confirm(accessConfirmOptions({ added: [{ who: values.name.trim(), where: company.name }] }));
    if (ok) create.mutate(values);
  };

  const busy = save.isPending || create.isPending;
  const unchanged = sameSet(selected, initial);
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      title={company ? (justCreated ? `Who manages ${company.name}?` : `HR for ${company.name}`) : ""}
      description="Share an HR who already looks after other companies, or create a new HR account."
      footer={
        mode === "existing" ? (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {justCreated && unchanged ? "Skip for now" : "Cancel"}
            </Button>
            <Button onClick={() => (unchanged ? onClose() : confirmAndSave())} loading={save.isPending} disabled={unchanged && !justCreated}>
              {unchanged && justCreated ? "Done" : "Save"}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => (accounts.length ? setMode("existing") : onClose())} disabled={busy}>
              {accounts.length ? "Back" : justCreated ? "Skip for now" : "Cancel"}
            </Button>
            <Button type="submit" form="new-hr-form" loading={create.isPending}>
              Create and add
            </Button>
          </>
        )
      }
    >
      {company && (
        <div className="flex flex-col gap-5">
          <Segmented
            label="How to add HR"
            value={mode}
            onChange={setMode}
            options={[
              { value: "existing", label: "Choose existing HR" },
              { value: "new", label: "Create new HR" },
            ]}
          />

          {mode === "existing" ? (
            all.isPending || linked.isPending ? (
              <PageLoader label="Loading HR accounts" />
            ) : all.isError || linked.isError ? (
              <ErrorState error={all.error || linked.error} onRetry={() => (all.refetch(), linked.refetch())} />
            ) : (
              <div className="flex flex-col gap-3">
                {accounts.length > 6 && (
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
                    <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search name or email" aria-label="Search HR accounts" className="pl-9" />
                  </div>
                )}
                <ul className="overflow-hidden rounded-lg border border-line-strong bg-surface">
                  {shown.map((a) => {
                    const checked = selected.includes(a.id);
                    const others = a.companies.filter((c) => c.id !== company.id);
                    return (
                      <li key={a.id} className="border-b border-line last:border-b-0">
                        <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-3 hover:bg-paper", checked && "bg-accent-soft/50")}>
                          <input type="checkbox" checked={checked} onChange={() => toggle(a.id)} className="size-4 accent-accent" />
                          <Avatar name={a.name} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2 text-sm font-medium">
                              <span className="truncate">{a.name}</span>
                              {a.status === "disabled" && <Badge>Disabled</Badge>}
                            </span>
                            <span className="block truncate text-xs text-muted">{a.email}</span>
                            <span className="mt-1 block truncate text-xs text-faint">
                              {others.length ? `Also manages ${others.map((c) => c.name).join(", ")}` : "No other companies"}
                            </span>
                          </span>
                          {checked && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
                        </label>
                      </li>
                    );
                  })}
                  {!shown.length && <li className="px-3 py-4 text-sm text-muted">No HR accounts match.</li>}
                </ul>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[0.8125rem] text-muted">
                    {selected.length === 0 ? "No one selected yet." : `${selected.length} selected`}
                  </p>
                  <Button variant="ghost" size="sm" onClick={() => setMode("new")}>
                    <UserPlus className="size-4" aria-hidden />
                    Create new HR
                  </Button>
                </div>
              </div>
            )
          ) : (
            <form id="new-hr-form" onSubmit={handleSubmit(confirmAndCreate)} noValidate className="flex flex-col gap-5">
              {accounts.length === 0 && all.isSuccess && (
                <p className="flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2.5 text-[0.8125rem] text-accent">
                  <Users className="size-4 shrink-0" aria-hidden />
                  There are no HR accounts yet, so create the first one.
                </p>
              )}
              <Field label="Full name" required error={formState.errors.name?.message}>
                {(a) => <Input {...a} autoFocus {...register("name")} />}
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Email" required error={formState.errors.email?.message}>
                  {(a) => <Input {...a} type="email" autoComplete="off" {...register("email")} />}
                </Field>
                <Field label="Phone" error={formState.errors.phone?.message}>
                  {(a) => <Input {...a} type="tel" {...register("phone")} />}
                </Field>
              </div>
              <Field label="Starting password" required hint={PASSWORD_HINT} error={formState.errors.password?.message}>
                {(a) => <PasswordWithGenerate fieldProps={a} register={register} setValue={setValue} getValues={getValues} />}
              </Field>
              <p className="text-[0.8125rem] text-muted">They'll manage {company.name}. You can share them with more companies later.</p>
            </form>
          )}
        </div>
      )}
    </Sheet>
  );
}
