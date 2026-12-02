import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { applyServerErrors } from "@/lib/form";
import { companyPath } from "@/lib/activeCompany";
import { EMPLOYMENT_TYPES, SALARY_CURRENCIES, defaultCurrency, useLookups } from "@/lib/employees";
import { COUNTRY_OPTIONS } from "@/lib/countries";
import { officeOf } from "@/lib/offices";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { FieldGrid, FormSection, Select } from "@/components/ui/FormFields";
import { Sheet } from "@/components/ui/Sheet";
import { EmployeePicker } from "./EmployeePicker";

const EMPTY = {
  first_name: "",
  middle_name: "",
  last_name: "",
  work_email: "",
  personal_email: "",
  phone: "",
  department_id: "",
  designation_id: "",
  employment_type: "full_time",
  work_location: "",
  expected_joining_date: "",
  joining_date: "",
  employee_code: "",
  reporting_manager_id: null,
  nationality: "",
  monthly_salary: "",
  salary_currency: "AED",
};

/** mode: "candidate" (offer stage) or "employee" (someone already working here). */
export function AddPersonSheet({ open, mode, company, onClose }) {
  const isCandidate = mode === "candidate";
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { departments, designations } = useLookups(company.id);

  const empty = { ...EMPTY, salary_currency: defaultCurrency(company) };
  const { register, handleSubmit, control, reset, setError, formState } = useForm({ defaultValues: empty });
  const { errors } = formState;

  useEffect(() => {
    if (open) reset({ ...EMPTY, salary_currency: defaultCurrency(company) });
  }, [open, reset, company]);

  const save = useMutation({
    mutationFn: (v) =>
      api.post(`/companies/${company.id}/employees`, {
        ...v,
        status: isCandidate ? "candidate" : "active",
        expected_joining_date: isCandidate ? v.expected_joining_date : "",
        joining_date: isCandidate ? "" : v.joining_date,
        employee_code: isCandidate ? "" : v.employee_code,
      }),
    onSuccess: ({ data }) => {
      toast.success(isCandidate ? `${data.full_name} added as a candidate` : `${data.full_name} added · ${data.employee_code}`);
      qc.invalidateQueries({ queryKey: ["employees", company.id] });
      qc.invalidateQueries({ queryKey: ["stats", company.id] });
      onClose();
      navigate(companyPath(company.id, `employees/${data.id}`));
    },
    onError: (err) => {
      if (err.code === "CONFLICT") setError("employee_code", { message: err.message });
      else if (!applyServerErrors(err, setError)) toast.error(err.message);
    },
  });

  return (
    <Sheet
      open={open}
      onClose={() => !save.isPending && onClose()}
      width="max-w-2xl"
      title={isCandidate ? "Add candidate" : "Add existing employee"}
      description={
        isCandidate
          ? "Someone you're offering a job to. When they join, convert them to an employee and they get an employee ID."
          : "Someone already working here. They get the next employee ID straight away."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="add-person" loading={save.isPending}>
            {isCandidate ? "Add candidate" : "Add employee"}
          </Button>
        </>
      }
    >
      <form id="add-person" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate className="flex flex-col gap-8">
        <FormSection title="Basic details">
          <FieldGrid
            register={register}
            errors={errors}
            fields={[
              { name: "first_name", label: "First name", required: true },
              { name: "last_name", label: "Last name" },
              { name: "nationality", label: "Nationality", type: "select", options: COUNTRY_OPTIONS, hint: "Decides which ID documents are asked for." },
              { name: "phone", label: `${officeOf(company).short} mobile`, type: "tel", placeholder: officeOf(company).phone },
              { name: isCandidate ? "personal_email" : "work_email", label: isCandidate ? "Personal email" : "Work email", type: "email" },
            ]}
          />
        </FormSection>

        <FormSection title="Job">
          <FieldGrid
            register={register}
            errors={errors}
            fields={[
              { name: "designation_id", label: "Designation", type: "select", options: designations, hint: designations.length ? undefined : "Add designations in Company setup." },
              { name: "department_id", label: "Department", type: "select", options: departments },
              { name: "employment_type", label: "Employment type", type: "select", options: EMPLOYMENT_TYPES, placeholder: "Select" },
              { name: "work_location", label: "Work location", placeholder: "e.g. Mumbai office" },
              isCandidate
                ? { name: "expected_joining_date", label: "Expected joining date", type: "date" }
                : { name: "joining_date", label: "Joining date", type: "date", required: true },
              ...(isCandidate ? [] : [{ name: "employee_code", label: "Employee ID", placeholder: `Auto: ${company.code}-0001`, hint: "Leave empty to generate the next one.", mono: true }]),
            ]}
          />
          <Field label="Reporting manager" error={errors.reporting_manager_id?.message}>
            {() => (
              <Controller
                control={control}
                name="reporting_manager_id"
                render={({ field }) => <EmployeePicker companyId={company.id} value={field.value} onChange={(id) => field.onChange(id)} invalid={Boolean(errors.reporting_manager_id)} />}
              />
            )}
          </Field>
        </FormSection>

        <FormSection title="Salary" description={isCandidate ? "The monthly salary being offered." : "Monthly salary."}>
          <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field label="Currency" error={errors.salary_currency?.message}>
              {(a) => <Select {...a} options={SALARY_CURRENCIES} placeholder="Pick a currency" {...register("salary_currency")} />}
            </Field>
            <Field label="Monthly salary" error={errors.monthly_salary?.message}>
              {(a) => <Input {...a} inputMode="decimal" placeholder="e.g. 8500" {...register("monthly_salary")} />}
            </Field>
          </div>
        </FormSection>
      </form>
    </Sheet>
  );
}
