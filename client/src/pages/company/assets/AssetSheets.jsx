import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/form";
import { ASSET_TYPES, CONDITIONS, TAG_PREFIX, assetName, typeOf } from "@/lib/assets";
import { today } from "@/lib/employees";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { FieldGrid, FormSection } from "@/components/ui/FormFields";
import { Sheet } from "@/components/ui/Sheet";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { EmployeePicker } from "../EmployeePicker";

export function AssetIcon({ type, size = "md" }) {
  const t = typeOf(type);
  const Icon = t.icon;
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center ring-1 ring-inset", size === "lg" ? "size-14 rounded-2xl" : size === "sm" ? "size-7 rounded-md" : "size-10 rounded-xl")}
      style={{ backgroundImage: `linear-gradient(135deg, ${t.color}10, ${t.color}24)`, color: t.color, "--tw-ring-color": `${t.color}30` }}
      aria-hidden
    >
      <Icon className={size === "lg" ? "size-8" : size === "sm" ? "size-[1.125rem]" : "size-6"} />
    </span>
  );
}

/** Refresh every query that shows assets after a change. */
export function useAssetInvalidation(companyId) {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ["assets", companyId] });
    qc.invalidateQueries({ queryKey: ["asset", companyId] });
    qc.invalidateQueries({ queryKey: ["asset-summary", companyId] });
    qc.invalidateQueries({ queryKey: ["employee-assets"] });
    qc.invalidateQueries({ queryKey: ["employee", companyId] });
    qc.invalidateQueries({ queryKey: ["stats", companyId] });
    // Taking an asset back can tick an exit checklist line.
    qc.invalidateQueries({ queryKey: ["exit"] });
    qc.invalidateQueries({ queryKey: ["exits", companyId] });
  };
}

const FIELDS_BY_TYPE = {
  laptop: [
    { name: "brand", label: "Make", placeholder: "e.g. Dell, HP, Apple" },
    { name: "model", label: "Model", placeholder: "e.g. Latitude 5440" },
    { name: "serial_number", label: "Serial number", mono: true },
    { name: "specs", label: "Configuration", placeholder: "e.g. i5 / 16 GB / 512 GB" },
  ],
  phone: [
    { name: "brand", label: "Make", placeholder: "e.g. Samsung, Apple" },
    { name: "model", label: "Model", placeholder: "e.g. Galaxy A15" },
    { name: "imei", label: "IMEI", mono: true, inputMode: "numeric", hint: "15 digits. Dial *#06# on the phone to see it." },
    { name: "imei2", label: "IMEI 2 (dual SIM)", mono: true, inputMode: "numeric" },
    { name: "serial_number", label: "Serial number", mono: true },
    { name: "sim_number", label: "SIM number in phone", type: "tel", placeholder: "Optional" },
  ],
  sim: [
    { name: "sim_number", label: "Mobile number", type: "tel", placeholder: "+971 50 123 4567" },
    { name: "sim_provider", label: "Provider", placeholder: "e.g. Etisalat (e&), du" },
    { name: "sim_iccid", label: "ICCID (printed on SIM)", mono: true, inputMode: "numeric" },
    { name: "specs", label: "Plan", placeholder: "e.g. AED 125 postpaid" },
  ],
  id_card: [
    { name: "id_card_number", label: "Card number", mono: true },
    { name: "specs", label: "Access", placeholder: "e.g. Office + parking" },
  ],
  other: [
    { name: "brand", label: "Make" },
    { name: "model", label: "Item", placeholder: "e.g. Monitor, Headset, Car key" },
    { name: "serial_number", label: "Serial number", mono: true },
    { name: "specs", label: "Details" },
  ],
};

const DETAIL_KEYS = ["brand", "model", "serial_number", "imei", "imei2", "sim_number", "sim_provider", "sim_iccid", "id_card_number", "specs", "purchase_cost", "asset_tag", "notes"];
const EMPTY_DETAILS = Object.fromEntries(DETAIL_KEYS.map((k) => [k, ""]));

/** Keep only fields that belong to this asset type, so switching type leaves no stray values. */
function detailsFor(type, values) {
  const keep = new Set(["type", "asset_tag", "purchase_cost", "notes", ...FIELDS_BY_TYPE[type].map((f) => f.name)]);
  return Object.fromEntries(Object.entries(values).filter(([k]) => keep.has(k)));
}

function TypePicker({ value, onChange, disabled }) {
  return (
    <div role="radiogroup" aria-label="Asset type" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {ASSET_TYPES.map((t) => {
        const Icon = t.icon;
        const on = value === t.value;
        return (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled && !on}
            onClick={() => onChange(t.value)}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-2 rounded-xl border px-2 py-3 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40",
              on ? "border-transparent bg-surface text-ink shadow-card ring-2" : "border-line-strong text-muted hover:border-line-strong hover:bg-paper hover:text-ink"
            )}
            style={on ? { "--tw-ring-color": t.color } : undefined}
          >
            <span
              className="flex size-10 items-center justify-center rounded-xl ring-1 ring-inset"
              style={{ backgroundImage: `linear-gradient(135deg, ${t.color}10, ${t.color}24)`, color: t.color, "--tw-ring-color": `${t.color}30` }}
            >
              <Icon className="size-6" aria-hidden />
            </span>
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Give something to an employee. With `employee` the person is fixed (from their profile);
 * otherwise HR picks the person. If the same item (IMEI / serial / number) was given before,
 * the server reuses its record so its history stays together.
 */
export function GiveAssetSheet({ open, onClose, companyId, employee, onSaved }) {
  const invalidate = useAssetInvalidation(companyId);
  const { register, handleSubmit, reset, watch, control, setError, formState } = useForm();

  useEffect(() => {
    if (open) reset({ type: "laptop", ...EMPTY_DETAILS, employee_id: employee?.id ?? null, assigned_on: today(), condition: "good", handover_notes: "" });
  }, [open, employee, reset]);

  const type = watch("type") || "laptop";

  const give = useMutation({
    mutationFn: (v) =>
      api.post(`/companies/${companyId}/assets`, {
        ...detailsFor(v.type, v),
        employee_id: v.employee_id,
        assigned_on: v.assigned_on,
        condition: v.condition,
        handover_notes: v.handover_notes,
      }),
    onSuccess: ({ data }) => {
      toast.success(`${assetName(data)} given to ${data.assigned_to_name} · ${data.asset_tag}`);
      invalidate();
      onSaved?.(data);
      onClose();
    },
    onError: (err) => {
      if (err.code === "CONFLICT") return toast.error(err.message);
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <Sheet
      open={open}
      onClose={() => !give.isPending && onClose()}
      width="max-w-2xl"
      title={employee ? `Give an asset to ${employee.full_name}` : "Give asset"}
      description="Record what was handed over. When it comes back, tick Given back."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={give.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="give-form" loading={give.isPending}>
            Give asset
          </Button>
        </>
      }
    >
      <form id="give-form" onSubmit={handleSubmit((v) => give.mutate(v))} noValidate className="flex flex-col gap-8">
        {!employee && (
          <Field label="Give to" required error={formState.errors.employee_id?.message}>
            {() => (
              <Controller
                control={control}
                name="employee_id"
                render={({ field }) => <EmployeePicker companyId={companyId} value={field.value} onChange={(id) => field.onChange(id)} invalid={Boolean(formState.errors.employee_id)} />}
              />
            )}
          </Field>
        )}

        <Controller control={control} name="type" render={({ field }) => <TypePicker value={field.value} onChange={field.onChange} />} />

        <FormSection title={`${typeOf(type).label} details`}>
          <FieldGrid register={register} errors={formState.errors} fields={FIELDS_BY_TYPE[type]} />
        </FormSection>

        <FormSection title="Hand-over">
          <FieldGrid
            register={register}
            errors={formState.errors}
            fields={[
              { name: "assigned_on", label: "Given on", type: "date", required: true },
              { name: "condition", label: "Condition", type: "select", options: CONDITIONS },
              { name: "handover_notes", label: "Notes", type: "textarea", span: 2, placeholder: "e.g. With charger and laptop bag" },
              { name: "asset_tag", label: "Asset tag", mono: true, placeholder: `Auto, e.g. ${TAG_PREFIX[type]}-0001`, hint: "Leave empty to generate one." },
              { name: "purchase_cost", label: "Value (AED)", inputMode: "decimal", hint: "Optional. Useful if it's not returned." },
            ]}
          />
        </FormSection>
      </form>
    </Sheet>
  );
}

/** Edit an asset's details (type can't change). */
export function EditAssetSheet({ open, onClose, companyId, asset }) {
  const invalidate = useAssetInvalidation(companyId);
  const { register, handleSubmit, reset, setError, formState } = useForm();

  useEffect(() => {
    if (open && asset) reset(Object.fromEntries(DETAIL_KEYS.map((k) => [k, asset[k] ?? ""])));
  }, [open, asset, reset]);

  const save = useMutation({
    mutationFn: (v) => api.patch(`/companies/${companyId}/assets/${asset.id}`, detailsFor(asset.type, v)),
    onSuccess: ({ data }) => {
      toast.success(`${data.asset_tag} updated`);
      invalidate();
      onClose();
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  if (!asset) return null;
  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      width="max-w-2xl"
      title={`Edit ${asset.asset_tag}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="edit-asset-form" loading={save.isPending}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-asset-form" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="flex flex-col gap-8">
        <FormSection title={`${typeOf(asset.type).label} details`}>
          <FieldGrid register={register} errors={formState.errors} fields={FIELDS_BY_TYPE[asset.type]} />
        </FormSection>
        <FormSection title="Other">
          <FieldGrid
            register={register}
            errors={formState.errors}
            fields={[
              { name: "asset_tag", label: "Asset tag", mono: true },
              { name: "purchase_cost", label: "Value (AED)", inputMode: "decimal" },
              { name: "notes", label: "Notes", type: "textarea", span: 2 },
            ]}
          />
        </FormSection>
      </form>
    </Sheet>
  );
}

/** Give a returned item to someone (again). */
export function GiveAgainSheet({ open, onClose, companyId, asset }) {
  const invalidate = useAssetInvalidation(companyId);
  const { register, handleSubmit, reset, control, setError, formState } = useForm();
  useEffect(() => {
    if (open) reset({ employee_id: null, assigned_on: today(), condition: asset?.condition ?? "good", handover_notes: "" });
  }, [open, asset, reset]);

  const give = useMutation({
    mutationFn: (v) => api.post(`/companies/${companyId}/assets/${asset.id}/assign`, v),
    onSuccess: ({ data }) => {
      toast.success(`${data.asset_tag} given to ${data.assigned_to_name}`);
      invalidate();
      onClose();
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  if (!asset) return null;
  return (
    <Sheet
      open={open}
      onClose={() => !give.isPending && onClose()}
      width="max-w-lg"
      title={`Give ${asset.asset_tag} to someone`}
      description={assetName(asset)}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={give.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="give-again-form" loading={give.isPending}>
            Give asset
          </Button>
        </>
      }
    >
      <form id="give-again-form" onSubmit={handleSubmit((v) => give.mutate(v))} noValidate className="flex flex-col gap-5">
        <Field label="Give to" required error={formState.errors.employee_id?.message}>
          {() => (
            <Controller
              control={control}
              name="employee_id"
              render={({ field }) => <EmployeePicker companyId={companyId} value={field.value} onChange={(id) => field.onChange(id)} invalid={Boolean(formState.errors.employee_id)} />}
            />
          )}
        </Field>
        <FieldGrid
          register={register}
          errors={formState.errors}
          fields={[
            { name: "assigned_on", label: "Given on", type: "date", required: true },
            { name: "condition", label: "Condition", type: "select", options: CONDITIONS },
            { name: "handover_notes", label: "Notes", type: "textarea", span: 2 },
          ]}
        />
      </form>
    </Sheet>
  );
}

/** One-click "given back" (today, same condition) with an Undo in the toast. */
export function useGiveBack(companyId) {
  const invalidate = useAssetInvalidation(companyId);
  const undo = useMutation({
    mutationFn: (asset) => api.post(`/companies/${companyId}/assets/${asset.id}/undo-return`),
    onSuccess: invalidate,
    onError: (err) => toast.error(err.message),
  });
  const confirm = useConfirm();
  const m = useMutation({
    mutationFn: (asset) => api.post(`/companies/${companyId}/assets/${asset.id}/return`, {}),
    onSuccess: ({ data }, asset) => {
      toast.success(`${data.asset_tag} given back`, { action: { label: "Undo", onClick: () => undo.mutate(asset) } });
      invalidate();
    },
    onError: (err) => toast.error(err.message),
  });
  /** Asks first. Pass the asset (id, asset_tag, brand/model/type) and who is returning it. */
  const mutate = async (asset, holder) => {
    const label = asset.asset_tag ? `${assetName(asset)} (${asset.asset_tag})` : "this asset";
    const who = holder ?? asset.assigned_to_name;
    const ok = await confirm({
      title: "Mark as given back?",
      body: (
        <>
          <span className="font-medium text-ink">{label}</span>
          {who ? <> will be recorded as returned by <span className="font-medium text-ink">{who}</span> today</> : " will be recorded as returned today"}, in its current condition.
          If it's missing or damaged, use "Not returned / damaged" on the asset instead.
        </>
      ),
      confirmLabel: "Yes, given back",
    });
    if (ok) m.mutate(asset);
  };
  return { ...m, mutate };
}

export function ReturnSheet({ open, onClose, companyId, asset }) {
  const invalidate = useAssetInvalidation(companyId);
  const { register, handleSubmit, reset, setError, formState } = useForm();

  useEffect(() => {
    if (open) reset({ returned_on: today(), condition: asset?.condition ?? "good", outcome: "returned", notes: "" });
  }, [open, asset, reset]);

  const ret = useMutation({
    mutationFn: (v) => api.post(`/companies/${companyId}/assets/${asset.id}/return`, v),
    onSuccess: ({ data }) => {
      toast.success(data.status === "lost" ? `${data.asset_tag} marked as not returned` : `${data.asset_tag} given back`);
      invalidate();
      onClose();
    },
    onError: (err) => {
      if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  if (!asset) return null;
  return (
    <Sheet
      open={open}
      onClose={() => !ret.isPending && onClose()}
      width="max-w-lg"
      title={`Return of ${asset.asset_tag}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={ret.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="return-form" loading={ret.isPending}>
            Save
          </Button>
        </>
      }
    >
      <div className="mb-6 flex items-center gap-3 rounded-lg bg-paper px-4 py-3">
        <AssetIcon type={asset.type} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.8125rem] font-medium">{assetName(asset)}</p>
          <p className="truncate text-xs text-muted">from {asset.assigned_to_name}</p>
        </div>
        {asset.assigned_to_name && <Avatar name={asset.assigned_to_name} size="sm" />}
      </div>
      <form id="return-form" onSubmit={handleSubmit((v) => ret.mutate(v))} noValidate>
        <FieldGrid
          register={register}
          errors={formState.errors}
          fields={[
            {
              name: "outcome",
              label: "What happened",
              type: "select",
              span: 2,
              placeholder: "Select",
              options: [
                { value: "returned", label: "Returned to the company" },
                { value: "lost", label: "Not returned (lost or kept)" },
              ],
            },
            { name: "returned_on", label: "Date", type: "date", required: true },
            { name: "condition", label: "Condition", type: "select", options: CONDITIONS, required: true },
            { name: "notes", label: "Notes", type: "textarea", span: 2, placeholder: "e.g. Charger missing, screen scratched" },
          ]}
        />
      </form>
    </Sheet>
  );
}
