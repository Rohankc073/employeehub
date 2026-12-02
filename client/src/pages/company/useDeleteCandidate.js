import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useConfirm } from "@/components/ui/ConfirmDialog";

/** Only people who never joined can be deleted; anyone who joined stays on record. */
export const canDelete = (e) => ["candidate", "not_joined"].includes(e?.status);

/**
 * Asks first, then deletes a candidate (or someone who did not join) with their details and
 * uploaded documents. `onDeleted` runs after it worked, e.g. to leave their profile.
 */
export function useDeleteCandidate(companyId, { onDeleted } = {}) {
  const qc = useQueryClient();
  const confirm = useConfirm();

  const mutation = useMutation({
    mutationFn: (e) => api.delete(`/companies/${companyId}/employees/${e.id}`),
    onSuccess: (_, e) => {
      toast.success(`${e.full_name} is deleted`);
      for (const key of ["employees", "employee", "stats", "offer-letters"]) qc.invalidateQueries({ queryKey: [key, companyId] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
      qc.invalidateQueries({ queryKey: ["search"] });
      onDeleted?.(e);
    },
    onError: (err) => toast.error(err.message),
  });

  const remove = async (e) => {
    const ok = await confirm({
      title: `Delete ${e.full_name}?`,
      body: "Their details and any documents you uploaded for them are removed for good. This can't be undone.",
      confirmLabel: "Delete",
      cancelLabel: "Keep",
      tone: "danger",
    });
    if (ok) mutation.mutate(e);
  };

  return { remove, isPending: mutation.isPending, pendingId: mutation.isPending ? mutation.variables?.id : null };
}
