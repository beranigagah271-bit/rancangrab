import type {
  HrEmployee,
  HrPayrollItem,
  HrSalaryDeductions,
  HrSalaryStructure,
} from '../types/rab.ts';

export interface EmployeeTenure {
  years: number;
  months: number;
  totalMonths: number;
  isFutureJoin: boolean;
}

/**
 * Calculates exact calendar Tenure (Masa Kerja) in full Years and remaining Months
 * between joinDate (YYYY-MM-DD) and referenceDate (defaults to today).
 */
export function calculateEmployeeTenure(
  joinDateStr: string,
  referenceDate: Date = new Date(),
): EmployeeTenure {
  if (!joinDateStr || !/^\d{4}-\d{2}-\d{2}$/.test(joinDateStr)) {
    return { years: 0, months: 0, totalMonths: 0, isFutureJoin: false };
  }
  const [yStr, mStr, dStr] = joinDateStr.split('-');
  const startY = Number(yStr);
  const startM = Number(mStr) - 1;
  const startD = Number(dStr);

  const refY = referenceDate.getFullYear();
  const refM = referenceDate.getMonth();
  const refD = referenceDate.getDate();

  const startUtc = Date.UTC(startY, startM, startD);
  const refUtc = Date.UTC(refY, refM, refD);
  if (startUtc > refUtc) {
    return { years: 0, months: 0, totalMonths: 0, isFutureJoin: true };
  }

  let totalMonths = (refY - startY) * 12 + (refM - startM);
  if (refD < startD) {
    totalMonths = Math.max(0, totalMonths - 1);
  }

  const years = Math.floor(totalMonths / 12);
  const months = totalMonths % 12;
  return {
    years,
    months,
    totalMonths,
    isFutureJoin: false,
  };
}

export function roundIdrInt(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.round(val));
}

export function computeSalaryTotals(input: {
  baseSalary: number;
  projectAllowance: number;
  deductions: Partial<HrSalaryDeductions>;
  bankName?: string;
  bankAccount?: string;
  npwp?: string;
}): HrSalaryStructure {
  const baseSalary = roundIdrInt(input.baseSalary);
  const projectAllowance = roundIdrInt(input.projectAllowance);
  const deductions: HrSalaryDeductions = {
    bpjsKesehatan: roundIdrInt(input.deductions.bpjsKesehatan ?? 0),
    bpjsKetenagakerjaan: roundIdrInt(input.deductions.bpjsKetenagakerjaan ?? 0),
    pph21: roundIdrInt(input.deductions.pph21 ?? 0),
    otherDeduction: roundIdrInt(input.deductions.otherDeduction ?? 0),
  };
  const grossPay = baseSalary + projectAllowance;
  const totalDeductions =
    deductions.bpjsKesehatan +
    deductions.bpjsKetenagakerjaan +
    deductions.pph21 +
    deductions.otherDeduction;
  const netPay = Math.max(0, grossPay - totalDeductions);
  return {
    baseSalary,
    projectAllowance,
    deductions,
    totalDeductions,
    grossPay,
    netPay,
    ...(input.bankName ? { bankName: input.bankName } : {}),
    ...(input.bankAccount ? { bankAccount: input.bankAccount } : {}),
    ...(input.npwp ? { npwp: input.npwp } : {}),
  };
}

export function computePayrollRunTotals(items: HrPayrollItem[]): {
  totalBaseSalary: number;
  totalProjectAllowance: number;
  totalGrossPay: number;
  totalPph21: number;
  totalOtherDeductions: number;
  totalDeductions: number;
  totalNetPay: number;
} {
  let totalBaseSalary = 0;
  let totalProjectAllowance = 0;
  let totalGrossPay = 0;
  let totalPph21 = 0;
  let totalOtherDeductions = 0;
  let totalDeductions = 0;
  let totalNetPay = 0;

  for (const item of items) {
    const base = roundIdrInt(item.baseSalary);
    const allow = roundIdrInt(item.projectAllowance);
    const pph = roundIdrInt(item.deductions?.pph21 ?? 0);
    const otherDed =
      roundIdrInt(item.deductions?.bpjsKesehatan ?? 0) +
      roundIdrInt(item.deductions?.bpjsKetenagakerjaan ?? 0) +
      roundIdrInt(item.deductions?.otherDeduction ?? 0);
    const ded = pph + otherDed;
    const gross = base + allow;
    const net = Math.max(0, gross - ded);

    totalBaseSalary += base;
    totalProjectAllowance += allow;
    totalGrossPay += gross;
    totalPph21 += pph;
    totalOtherDeductions += otherDed;
    totalDeductions += ded;
    totalNetPay += net;
  }

  return {
    totalBaseSalary,
    totalProjectAllowance,
    totalGrossPay,
    totalPph21,
    totalOtherDeductions,
    totalDeductions,
    totalNetPay,
  };
}

/**
 * Strips all private compensation/banking/tax numbers when serving directory records
 * to Project Manager or Estimator roles.
 */
export function redactEmployeePrivateFields(employee: HrEmployee): HrEmployee {
  const { salary: _omittedSalary, ...publicProfile } = employee;
  return publicProfile;
}
