// Everything under /api/companies/:companyId/... is checked once here:
// the id must be numeric and the signed-in user must have access to that company.
const express = require("express");
const { numericParam } = require("../lib/validate");
const { requireCompanyAccess } = require("../middleware/auth");

const router = express.Router({ mergeParams: true });
router.param("companyId", numericParam);

const scoped = express.Router({ mergeParams: true });
scoped.use(requireCompanyAccess());

scoped.use("/stats", require("./employees/stats.routes"));
scoped.use("/departments", require("./org/org.routes").departments);
scoped.use("/designations", require("./org/org.routes").designations);
scoped.use("/employees", require("./employees/employees.routes"));
scoped.use("/employees/:employeeId/documents", require("./employees/documents.routes"));
scoped.use("/employees/:employeeId/assets", require("./assets/employeeAssets.routes"));
scoped.use("/employees/:employeeId/exit", require("./exits/exits.routes").employeeRouter);
scoped.use("/assets", require("./assets/assets.routes"));
scoped.use("/exits", require("./exits/exits.routes").router);
scoped.use("/offer-templates", require("./offers/templates.routes"));
scoped.use("/offer-letters", require("./offers/letters.routes"));
scoped.use("/attendance", require("./attendance/attendance.routes").attendance);
scoped.use("/holidays", require("./attendance/attendance.routes").holidays);
scoped.use("/payroll", require("./payroll/payroll.routes"));

router.use("/:companyId", scoped);

module.exports = router;
