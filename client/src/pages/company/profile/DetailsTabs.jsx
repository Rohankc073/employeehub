import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Controller } from "react-hook-form";
import { useMutation } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDate, formatDays, DAYS } from "@/lib/format";
import { COUNTRY_OPTIONS, countryName, flagOf, nationalIdLabel } from "@/lib/countries";
import { EMPLOYMENT_TYPES, GENDERS, MARITAL, SALARY_CURRENCIES, expiryState, formatMoney, labelOf, useLookups } from "@/lib/employees";
import { cn } from "@/lib/cn";
import { officeOf } from "@/lib/offices";
import { Badge } from "@/components/ui/Badge";
import { Field } from "@/components/ui/Field";
import { EditSectionSheet, InfoCard } from "./EditSection";
import { EmployeePicker } from "../EmployeePicker";

const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj[k] ?? ""]));

/**
 * Contact labels for where the company's office is: "India mobile", "Address in India".
 * For someone from the office's own country the "home-country" fields become "other" ones.
 */
function useContactLabels(employee) {
  const { company } = useOutletContext() ?? {};
  const office = officeOf(company);
  const local = employee.nationality === office.code;
  return {
    phone: `${office.short} mobile`,
    phonePlaceholder: office.phone,
    altPhone: local ? "Other number" : "Home-country number",
    address: `Address in ${office.short}`,
    permanentAddress: local ? "Permanent address" : "Home-country address",
  };
}

/** "12 Mar 2027" plus a red/amber badge when expired or expiring within 60 days. */
export function ExpiryValue({ date }) {
  if (!date) return null;
  const state = expiryState(date);
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {formatDate(date)}
      {state === "expired" && <Badge tone="danger">Expired</Badge>}
      {state === "soon" && <Badge tone="warn">Expires soon</Badge>}
    </span>
  );
}

function useSections(employee) {
  const { departments, designations } = useLookups(employee.company_id);
  const labels = useContactLabels(employee);
  const isCandidate = employee.status === "candidate";
  const idLabel = nationalIdLabel(employee.nationality);
  const isEmirati = employee.nationality === "AE";

  return {
    personal: {
      title: "Personal details",
      fields: [
        { name: "first_name", label: "First name", required: true },
        { name: "middle_name", label: "Middle name" },
        { name: "last_name", label: "Last name" },
        { name: "nationality", label: "Nationality", type: "select", options: COUNTRY_OPTIONS, hint: "Decides which ID documents are asked for." },
        { name: "gender", label: "Gender", type: "select", options: GENDERS },
        { name: "date_of_birth", label: "Date of birth", type: "date" },
        { name: "marital_status", label: "Marital status", type: "select", options: MARITAL },
      ],
      toForm: (e) => pick(e, ["first_name", "middle_name", "last_name", "nationality", "gender", "date_of_birth", "marital_status"]),
    },
    contact: {
      title: "Contact details",
      fields: [
        { name: "work_email", label: "Work email", type: "email" },
        { name: "personal_email", label: "Personal email", type: "email" },
        { name: "phone", label: labels.phone, type: "tel", placeholder: labels.phonePlaceholder },
        { name: "alt_phone", label: labels.altPhone, type: "tel" },
        { name: "current_address", label: labels.address, type: "textarea", span: 2 },
        { name: "permanent_address", label: labels.permanentAddress, type: "textarea", span: 2 },
      ],
      toForm: (e) => pick(e, ["work_email", "personal_email", "phone", "alt_phone", "current_address", "permanent_address"]),
    },
    emergency: {
      title: "Emergency contact",
      fields: [
        { name: "emergency_name", label: "Name" },
        { name: "emergency_relation", label: "Relationship", placeholder: "e.g. Father, Spouse" },
        { name: "emergency_phone", label: "Phone", type: "tel" },
      ],
      toForm: (e) => pick(e, ["emergency_name", "emergency_relation", "emergency_phone"]),
    },
    identity: {
      title: "Passport and ID",
      description: idLabel && !isEmirati ? `${idLabel} is stored encrypted. Leave it blank to keep what's saved.` : undefined,
      fields: [
        { name: "passport_number", label: "Passport number", mono: true },
        { name: "passport_expiry", label: "Passport expiry", type: "date" },
        ...(idLabel && !isEmirati
          ? [{ name: "national_id_number", label: `${idLabel} number`, placeholder: employee.national_id_masked || "", mono: true, span: 2 }]
          : []),
      ],
      toForm: (e) => ({
        ...pick(e, ["passport_number", "passport_expiry"]),
        national_id_number: "",
      }),
      toBody: (v) => {
        const body = { ...v };
        if (!body.national_id_number) delete body.national_id_number;
        return body;
      },
    },
    job: {
      title: "Job details",
      fields: [
        ...(isCandidate ? [] : [{ name: "employee_code", label: "Employee ID", mono: true, required: true }]),
        { name: "designation_id", label: "Designation", type: "select", options: designations },
        { name: "department_id", label: "Department", type: "select", options: departments },
        { name: "employment_type", label: "Employment type", type: "select", options: EMPLOYMENT_TYPES },
        { name: "work_location", label: "Work location" },
        isCandidate ? { name: "expected_joining_date", label: "Expected joining date", type: "date" } : { name: "joining_date", label: "Joining date", type: "date" },
        { name: "probation_end_date", label: "Probation ends", type: "date" },
      ],
      toForm: (e) => ({
        ...pick(e, ["employee_code", "employment_type", "work_location", "expected_joining_date", "joining_date", "probation_end_date"]),
        designation_id: e.designation_id ? String(e.designation_id) : "",
        department_id: e.department_id ? String(e.department_id) : "",
        reporting_manager_id: e.reporting_manager_id,
      }),
      toBody: (v) => {
        const body = { ...v };
        if (isCandidate) delete body.employee_code;
        return body;
      },
      extra: ({ control }) => (
        <Field label="Reporting manager">
          {() => (
            <Controller
              control={control}
              name="reporting_manager_id"
              render={({ field }) => (
                <EmployeePicker companyId={employee.company_id} value={field.value} valueLabel={employee.manager_name} excludeId={employee.id} onChange={(id) => field.onChange(id)} />
              )}
            />
          )}
        </Field>
      ),
    },
    salary: {
      title: "Salary",
      fields: [
        { name: "salary_currency", label: "Currency", type: "select", options: SALARY_CURRENCIES, placeholder: "Pick a currency" },
        { name: "monthly_salary", label: "Monthly salary", inputMode: "decimal", placeholder: "e.g. 8500" },
      ],
      toForm: (e) => ({ salary_currency: e.salary_currency || "AED", monthly_salary: e.monthly_salary ? String(Number(e.monthly_salary)) : "" }),
    },
    weeklyOff: {
      title: "Weekly off",
      fields: [],
      toForm: (e) => ({ mode: e.weekly_off_override === null ? "company" : "custom", days: e.weekly_off_override ?? e.weekly_off_days }),
      toBody: (v) => ({ weekly_off_override: v.mode === "company" ? null : v.days }),
      extra: ({ control }) => (
        <Controller
          control={control}
          name="mode"
          render={({ field: mode }) => (
            <div className="flex flex-col gap-4">
              {[
                ["company", "Follow the company's weekly off"],
                ["custom", "Set different days for this person"],
              ].map(([value, label]) => (
                <label key={value} className="flex items-center gap-2.5 text-sm">
                  <input type="radio" checked={mode.value === value} onChange={() => mode.onChange(value)} className="size-4 accent-accent" />
                  {label}
                </label>
              ))}
              {mode.value === "custom" && (
                <Controller
                  control={control}
                  name="days"
                  render={({ field }) => (
                    <div className="flex flex-wrap gap-1.5 pl-6" role="group" aria-label="Weekly off days">
                      {DAYS.map((d) => {
                        const on = field.value?.includes(d.value);
                        return (
                          <button
                            key={d.value}
                            type="button"
                            aria-pressed={on}
                            onClick={() => field.onChange(on ? field.value.filter((x) => x !== d.value) : [...(field.value ?? []), d.value])}
                            className={cn("h-8 w-12 rounded-md border text-[0.8125rem] font-medium", on ? "border-accent bg-accent text-white" : "border-line-strong text-muted hover:text-ink")}
                          >
                            {d.short}
                          </button>
                        );
                      })}
                    </div>
                  )}
                />
              )}
            </div>
          )}
        />
      ),
    },
    notes: {
      title: "Notes",
      fields: [{ name: "notes", label: "Notes", type: "textarea", span: 2, placeholder: "Anything HR should remember about this person" }],
      toForm: (e) => pick(e, ["notes"]),
    },
  };
}

function SensitiveValue({ employee, field, masked }) {
  const [shown, setShown] = useState(null);
  const reveal = useMutation({
    mutationFn: () => api.get(`/companies/${employee.company_id}/employees/${employee.id}/sensitive`),
    onSuccess: ({ data }) => setShown(data[field]),
    onError: (err) => toast.error(err.message),
  });
  return (
    <span className="inline-flex items-center gap-2 font-mono">
      {shown ?? masked}
      <button
        type="button"
        onClick={() => (shown ? setShown(null) : reveal.mutate())}
        className="rounded p-0.5 text-faint hover:text-accent"
        aria-label={shown ? "Hide" : "Show full number (this is logged)"}
        title={shown ? "Hide" : "Show full number (this is logged)"}
      >
        {shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
      </button>
    </span>
  );
}

function Sections({ employee, render }) {
  const sections = useSections(employee);
  const [editing, setEditing] = useState(null);
  const s = editing ? sections[editing] : null;
  return (
    <>
      {render((key) => () => setEditing(key))}
      {s && (
        <EditSectionSheet
          open
          onClose={() => setEditing(null)}
          title={s.title}
          description={s.description}
          employee={employee}
          companyId={employee.company_id}
          fields={s.fields}
          toForm={s.toForm}
          toBody={s.toBody}
          extra={s.extra}
        />
      )}
    </>
  );
}

const mono = (v) => v && <span className="font-mono">{v}</span>;
const expiry = (d) => d && <ExpiryValue date={d} />;

export function OverviewTab({ employee: e }) {
  const labels = useContactLabels(e);
  const idLabel = nationalIdLabel(e.nationality);
  const isEmirati = e.nationality === "AE";
  return (
    <Sections
      employee={e}
      render={(edit) => (
        <div className="grid gap-5 xl:grid-cols-2 4xl:grid-cols-4">
          <InfoCard
            title="Personal details"
            onEdit={edit("personal")}
            items={[
              ["Full name", e.full_name],
              ["Nationality", e.nationality && `${flagOf(e.nationality)} ${countryName(e.nationality)}`],
              ["Gender", e.gender && labelOf(GENDERS, e.gender)],
              ["Date of birth", e.date_of_birth && formatDate(e.date_of_birth)],
              ["Marital status", e.marital_status && labelOf(MARITAL, e.marital_status)],
            ]}
          />
          <InfoCard
            title="Passport and ID"
            onEdit={edit("identity")}
            items={[
              ["Passport number", mono(e.passport_number)],
              ["Passport expiry", expiry(e.passport_expiry)],
              ...(idLabel && !isEmirati ? [[idLabel, e.national_id_masked && <SensitiveValue employee={e} field="national_id_number" masked={e.national_id_masked} />, { span: 2 }]] : []),
            ]}
          />
          <InfoCard
            title="Contact details"
            onEdit={edit("contact")}
            items={[
              ["Work email", e.work_email],
              ["Personal email", e.personal_email],
              [labels.phone, e.phone],
              [labels.altPhone, e.alt_phone],
              [labels.address, e.current_address, { span: 2 }],
              [labels.permanentAddress, e.permanent_address, { span: 2 }],
            ]}
          />
          <InfoCard
            title="Emergency contact"
            onEdit={edit("emergency")}
            items={[
              ["Name", e.emergency_name],
              ["Relationship", e.emergency_relation],
              ["Phone", e.emergency_phone],
            ]}
          />
        </div>
      )}
    />
  );
}

export function JobTab({ employee: e }) {
  const isCandidate = e.status === "candidate";
  return (
    <Sections
      employee={e}
      render={(edit) => (
        <div className="grid gap-5 xl:grid-cols-2">
          <InfoCard
            title="Job details"
            onEdit={edit("job")}
            items={[
              ...(isCandidate ? [] : [["Employee ID", mono(e.employee_code)]]),
              ["Designation", e.designation_name],
              ["Department", e.department_name],
              ["Reporting manager", e.manager_name],
              ["Employment type", labelOf(EMPLOYMENT_TYPES, e.employment_type)],
              ["Work location", e.work_location],
              isCandidate ? ["Expected joining", e.expected_joining_date && formatDate(e.expected_joining_date)] : ["Joining date", e.joining_date && formatDate(e.joining_date)],
              ["Probation ends", e.probation_end_date && formatDate(e.probation_end_date)],
            ]}
          />
          <div className="flex flex-col gap-5">
            <InfoCard title="Salary" onEdit={edit("salary")}>
              <div className="px-5 py-4">
                <p className="text-xs text-muted">{isCandidate ? "Offered monthly salary" : "Monthly salary"}</p>
                <p className="mt-0.5 text-2xl font-semibold tabular-nums">{e.monthly_salary ? formatMoney(e.monthly_salary, e.salary_currency) : <span className="text-base font-normal text-faint">Not added</span>}</p>
              </div>
            </InfoCard>
            <InfoCard
              title="Weekly off"
              onEdit={edit("weeklyOff")}
              items={[
                ["Days off", formatDays(e.weekly_off_days)],
                ["Source", e.weekly_off_override === null ? "Company default" : "Set for this person"],
              ]}
            />
            <InfoCard title="Notes" onEdit={edit("notes")} items={[["Notes", e.notes && <span className="font-normal whitespace-pre-line">{e.notes}</span>, { span: 2 }]]} />
          </div>
        </div>
      )}
    />
  );
}
