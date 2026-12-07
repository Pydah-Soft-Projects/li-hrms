const bcrypt = require('bcryptjs');
const ShiftDuration = require('../../shifts/model/ShiftDuration');
const Shift = require('../../shifts/model/Shift');
const Division = require('../../departments/model/Division');
const Department = require('../../departments/model/Department');
const Designation = require('../../departments/model/Designation');
const EmployeeGroup = require('../../employees/model/EmployeeGroup');
const DepartmentSettings = require('../../departments/model/DepartmentSettings');
const DivisionWorkflowSettings = require('../../departments/model/DivisionWorkflowSettings');
const AllowanceDeductionMaster = require('../../allowances-deductions/model/AllowanceDeductionMaster');
const User = require('../../users/model/User');
const UserHistory = require('../../users/model/UserHistory');
const Employee = require('../../employees/model/Employee');
const EmployeeHistory = require('../../employees/model/EmployeeHistory');
const RoleAssignment = require('../../workspaces/model/RoleAssignment');
const { ensureDoc } = require('./utils');

const DEMO_PASSWORD = 'Demo@123';

async function seedOrgAndEmployees(stats, { workspaceMap }) {
  // Pre-hash demo password once (User and Employee pre-save hooks skip re-hashing bcrypt hashes)
  const hashedDemoPassword = await bcrypt.hash(DEMO_PASSWORD, 12);

  // 1. Shift Durations
  for (const dur of [4, 8, 9]) {
    await ensureDoc(ShiftDuration, { duration: dur }, { duration: dur, isActive: true }, stats, 'ShiftDuration');
  }

  // 2. Shifts
  const shiftSpecs = [
    {
      name: 'General Campus Shift',
      startTime: '09:00',
      endTime: '17:00',
      duration: 8,
      payableShifts: 1,
      gracePeriod: 15,
      firstHalf: { startTime: '09:00', endTime: '13:00', duration: 4, gracePeriod: 15, payableShifts: 0.5 },
      break: { startTime: '13:00', endTime: '13:45' },
      secondHalf: { startTime: '13:45', endTime: '17:00', duration: 3.25, gracePeriod: 15, payableShifts: 0.5 },
      isActive: true,
    },
    {
      name: 'Morning Academic Shift',
      startTime: '08:00',
      endTime: '16:00',
      duration: 8,
      payableShifts: 1,
      gracePeriod: 15,
      firstHalf: { startTime: '08:00', endTime: '12:00', duration: 4, gracePeriod: 15, payableShifts: 0.5 },
      break: { startTime: '12:00', endTime: '12:30' },
      secondHalf: { startTime: '12:30', endTime: '16:00', duration: 3.5, gracePeriod: 15, payableShifts: 0.5 },
      isActive: true,
    },
    {
      name: 'Evening Lab Shift',
      startTime: '13:00',
      endTime: '21:00',
      duration: 8,
      payableShifts: 1,
      gracePeriod: 15,
      isActive: true,
    },
    {
      name: 'Night Security Shift',
      startTime: '22:00',
      endTime: '06:00',
      duration: 8,
      payableShifts: 1,
      gracePeriod: 15,
      isActive: true,
    },
  ];

  const shiftMap = {};
  for (const s of shiftSpecs) {
    const { doc } = await ensureDoc(Shift, { name: s.name }, s, stats, 'Shift');
    shiftMap[s.name] = doc;
  }

  // 3. Employee Groups
  const groupSpecs = [
    { name: 'Teaching Faculty', code: 'TEACH', description: 'Professors, Associate & Assistant Professors', isActive: true },
    { name: 'Non-Teaching & Admin', code: 'ADMIN_STAFF', description: 'Lab Technicians, HR, Accounts & Admin Officers', isActive: true },
    { name: 'Campus Support & Security', code: 'SUPPORT', description: 'Security & Campus Maintenance Staff', isActive: true },
  ];
  const groupMap = {};
  for (const g of groupSpecs) {
    const { doc } = await ensureDoc(EmployeeGroup, { name: g.name }, g, stats, 'EmployeeGroup');
    groupMap[g.code] = doc;
  }

  // 4. Divisions
  const divisionSpecs = [
    { name: 'Pydah College of Engineering', code: 'ENG', description: 'B.Tech & M.Tech Engineering Campus', processingMode: { mode: 'multi_shift' }, isActive: true },
    { name: 'Pydah College of Pharmacy', code: 'PHARM', description: 'B.Pharm & M.Pharm Campus', processingMode: { mode: 'multi_shift' }, isActive: true },
    { name: 'Pydah Degree & PG College', code: 'DEG', description: 'UG, PG & Management Campus', processingMode: { mode: 'single_shift' }, isActive: true },
  ];
  const divisionMap = {};
  for (const d of divisionSpecs) {
    const { doc } = await ensureDoc(Division, { code: d.code }, d, stats, 'Division');
    divisionMap[d.code] = doc;
  }

  // 5. Departments
  const deptSpecs = [
    { name: 'Computer Science & Engineering', code: 'CSE', divCodes: ['ENG'], description: 'CSE & AI/ML Department' },
    { name: 'Electronics & Communication', code: 'ECE', divCodes: ['ENG'], description: 'ECE & Embedded Systems' },
    { name: 'Pharmaceutical Sciences', code: 'PHARM', divCodes: ['PHARM'], description: 'Pharmaceutics & Pharmacology' },
    { name: 'Management & Commerce', code: 'MGMT', divCodes: ['DEG'], description: 'MBA, BBA & B.Com Programs' },
    { name: 'Administration & HR', code: 'ADMIN', divCodes: ['ENG', 'PHARM', 'DEG'], description: 'Central HR, Accounts & Admin' },
    { name: 'Campus Operations & Security', code: 'CAMPUS', divCodes: ['ENG', 'PHARM', 'DEG'], description: 'Facility, Lab & Gate Security' },
  ];
  const deptMap = {};
  for (const dp of deptSpecs) {
    const divisions = dp.divCodes.map((c) => divisionMap[c]._id);
    const { doc } = await ensureDoc(
      Department,
      { code: dp.code },
      {
        name: dp.name,
        code: dp.code,
        description: dp.description,
        divisions,
        shifts: [{ shiftId: shiftMap['General Campus Shift']._id, gender: 'All' }],
        isActive: true,
      },
      stats,
      'Department'
    );
    deptMap[dp.code] = doc;
  }

  // Link departments back to divisions
  for (const divCode of Object.keys(divisionMap)) {
    const div = divisionMap[divCode];
    const matchingDeptIds = deptSpecs
      .filter((d) => d.divCodes.includes(divCode))
      .map((d) => deptMap[d.code]._id);
    await Division.updateOne({ _id: div._id }, { $addToSet: { departments: { $each: matchingDeptIds } } });
  }

  // 6. Designations
  const designationNames = [
    'Professor',
    'Associate Professor',
    'Assistant Professor',
    'Lab Technician',
    'HR Manager',
    'HR Executive',
    'Senior Accountant',
    'Administrative Officer',
    'Security Supervisor',
    'Security Guard',
  ];
  const desigMap = {};
  for (const name of designationNames) {
    const { doc } = await ensureDoc(
      Designation,
      { name },
      { name, isActive: true, shifts: [{ shiftId: shiftMap['General Campus Shift']._id, gender: 'All' }] },
      stats,
      'Designation'
    );
    desigMap[name] = doc;
  }

  // 7. AllowanceDeductionMaster
  const allowanceMasters = [
    { name: 'House Rent Allowance (HRA)', category: 'allowance', globalRule: { type: 'percentage', percentage: 20, percentageBase: 'basic' }, isActive: true },
    { name: 'Dearness Allowance (DA)', category: 'allowance', globalRule: { type: 'percentage', percentage: 10, percentageBase: 'basic' }, isActive: true },
    { name: 'Transport Allowance', category: 'allowance', globalRule: { type: 'fixed', amount: 1800 }, isActive: true },
    { name: 'Academic Research Allowance', category: 'allowance', globalRule: { type: 'fixed', amount: 2500 }, isActive: true },
    { name: 'Staff Welfare Fund', category: 'deduction', globalRule: { type: 'fixed', amount: 250 }, isActive: true },
    { name: 'Campus Canteen Deduction', category: 'deduction', globalRule: { type: 'fixed', amount: 600 }, isActive: true },
  ];
  const masterMap = {};
  for (const m of allowanceMasters) {
    const { doc } = await ensureDoc(AllowanceDeductionMaster, { name: m.name }, m, stats, 'AllowanceDeductionMaster');
    masterMap[m.name] = doc;
  }

  // 8. Admin / Leadership Users (non-employee or linked)
  const { doc: superAdminUser } = await ensureDoc(
    User,
    { email: 'superadmin@pydah-demo.edu.in' },
    {
      email: 'superadmin@pydah-demo.edu.in',
      password: hashedDemoPassword,
      name: 'Raghavendra Rao (Super Admin)',
      role: 'super_admin',
      roles: ['super_admin'],
      scope: 'global',
      dataScope: 'all',
      isActive: true,
    },
    stats,
    'User'
  );

  const { doc: subAdminUser } = await ensureDoc(
    User,
    { email: 'subadmin@pydah-demo.edu.in' },
    {
      email: 'subadmin@pydah-demo.edu.in',
      password: hashedDemoPassword,
      name: 'Srinivasulu Naidu (Campus Director)',
      role: 'sub_admin',
      roles: ['sub_admin'],
      scope: 'global',
      dataScope: 'all',
      isActive: true,
    },
    stats,
    'User'
  );

  // 9. DepartmentSettings & DivisionWorkflowSettings
  for (const divCode of ['ENG', 'PHARM', 'DEG']) {
    await ensureDoc(
      DivisionWorkflowSettings,
      { division: divisionMap[divCode]._id },
      {
        division: divisionMap[divCode]._id,
        workflows: {
          leave: { isEnabled: true, finalAuthority: 'hr' },
          od: { isEnabled: true, finalAuthority: 'hr' },
          ccl: { isEnabled: true, finalAuthority: 'hr' },
          loan: { isEnabled: true, finalAuthority: 'hr' },
        },
        createdBy: superAdminUser._id,
      },
      stats,
      'DivisionWorkflowSettings'
    );
  }

  for (const dpCode of ['CSE', 'PHARM', 'MGMT']) {
    const divId = deptMap[dpCode].divisions[0];
    await ensureDoc(
      DepartmentSettings,
      { department: deptMap[dpCode]._id, division: divId },
      {
        department: deptMap[dpCode]._id,
        division: divId,
        leaves: { elEarningType: 'attendance_based', leavesPerDay: 1 },
        createdBy: superAdminUser._id,
      },
      stats,
      'DepartmentSettings'
    );
  }

  // 10. 28 Realistic Indian Employees (with linked Users for HR, Manager, HODs, and sample Employees)
  const employeeFixtures = [
    // Leadership / HR / HODs
    { emp_no: 'PYD1001', name: 'Dr. Venkata Ramana Murthy', gender: 'Male', div: 'ENG', dept: 'ADMIN', desig: 'Administrative Officer', group: 'ADMIN_STAFF', role: 'manager', email: 'principal@pydah-demo.edu.in', phone: '9848011001', salary: 95000, doj: '2018-06-01', dob: '1972-12-18', city: 'Kakinada' },
    { emp_no: 'PYD1002', name: 'Anitha Kumari Bollapragada', gender: 'Female', div: 'ENG', dept: 'ADMIN', desig: 'HR Manager', group: 'ADMIN_STAFF', role: 'hr', email: 'hr@pydah-demo.edu.in', phone: '9848011002', salary: 68000, doj: '2019-04-10', dob: '1986-05-14', city: 'Kakinada' },
    { emp_no: 'PYD1003', name: 'Kiran Kumar Varma', gender: 'Male', div: 'ENG', dept: 'ADMIN', desig: 'HR Executive', group: 'ADMIN_STAFF', role: 'hr', email: 'hr.exec@pydah-demo.edu.in', phone: '9848011003', salary: 38000, doj: '2022-07-15', dob: '1993-08-22', city: 'Rajahmundry' },
    { emp_no: 'PYD1004', name: 'Dr. Satyanarayana Raju P.', gender: 'Male', div: 'ENG', dept: 'CSE', desig: 'Professor', group: 'TEACH', role: 'hod', email: 'hod.cse@pydah-demo.edu.in', phone: '9848011004', salary: 85000, doj: '2017-07-01', dob: '1978-03-11', city: 'Kakinada' },
    { emp_no: 'PYD1005', name: 'Dr. Padmavathi Devi S.', gender: 'Female', div: 'PHARM', dept: 'PHARM', desig: 'Professor', group: 'TEACH', role: 'hod', email: 'hod.pharm@pydah-demo.edu.in', phone: '9848011005', salary: 82000, doj: '2018-08-01', dob: '1979-12-22', city: 'Kakinada' },
    { emp_no: 'PYD1006', name: 'Dr. Narasimha Rao G.', gender: 'Male', div: 'DEG', dept: 'MGMT', desig: 'Professor', group: 'TEACH', role: 'hod', email: 'hod.deg@pydah-demo.edu.in', phone: '9848011006', salary: 76000, doj: '2019-06-15', dob: '1980-09-05', city: 'Yanam' },

    // CSE Department (ENG)
    { emp_no: 'PYD1007', name: 'Suresh Babu Polavarapu', gender: 'Male', div: 'ENG', dept: 'CSE', desig: 'Associate Professor', group: 'TEACH', role: 'employee', email: 'suresh.cse@pydah-demo.edu.in', phone: '9848011007', salary: 62000, doj: '2020-07-01', dob: '1985-11-12', city: 'Kakinada' },
    { emp_no: 'PYD1008', name: 'Lakshmi Prasanna Ch.', gender: 'Female', div: 'ENG', dept: 'CSE', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'lakshmi.cse@pydah-demo.edu.in', phone: '9848011008', salary: 46000, doj: '2021-08-10', dob: '1991-04-19', city: 'Rajahmundry' },
    { emp_no: 'PYD1009', name: 'Harishankar Reddy M.', gender: 'Male', div: 'ENG', dept: 'CSE', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'hari.cse@pydah-demo.edu.in', phone: '9848011009', salary: 45000, doj: '2022-01-20', dob: '1992-07-08', city: 'Kakinada' },
    { emp_no: 'PYD1010', name: 'Divya Bharathi K.', gender: 'Female', div: 'ENG', dept: 'CSE', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'divya.cse@pydah-demo.edu.in', phone: '9848011010', salary: 44000, doj: '2023-06-05', dob: '1994-12-28', city: 'Amalapuram' },
    { emp_no: 'PYD1011', name: 'Prakash Rao Vemuri', gender: 'Male', div: 'ENG', dept: 'CSE', desig: 'Lab Technician', group: 'ADMIN_STAFF', role: 'employee', email: 'prakash.lab@pydah-demo.edu.in', phone: '9848011011', salary: 26000, doj: '2021-03-15', dob: '1990-02-14', city: 'Kakinada' },

    // ECE Department (ENG)
    { emp_no: 'PYD1012', name: 'Dr. Ramesh Chandra K.', gender: 'Male', div: 'ENG', dept: 'ECE', desig: 'Associate Professor', group: 'TEACH', role: 'employee', email: 'ramesh.ece@pydah-demo.edu.in', phone: '9848011012', salary: 64000, doj: '2019-09-01', dob: '1984-06-30', city: 'Visakhapatnam' },
    { emp_no: 'PYD1013', name: 'Swapna Madhuri T.', gender: 'Female', div: 'ENG', dept: 'ECE', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'swapna.ece@pydah-demo.edu.in', phone: '9848011013', salary: 46000, doj: '2021-11-01', dob: '1991-10-16', city: 'Kakinada' },
    { emp_no: 'PYD1014', name: 'Mahesh Babu D.', gender: 'Male', div: 'ENG', dept: 'ECE', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'mahesh.ece@pydah-demo.edu.in', phone: '9848011014', salary: 43000, doj: '2023-07-12', dob: '1993-01-25', city: 'Samalkot' },
    { emp_no: 'PYD1015', name: 'Nagaraju Gubbala', gender: 'Male', div: 'ENG', dept: 'ECE', desig: 'Lab Technician', group: 'ADMIN_STAFF', role: 'employee', email: 'nagaraju.ece@pydah-demo.edu.in', phone: '9848011015', salary: 24500, doj: '2022-09-01', dob: '1995-05-03', city: 'Kakinada' },

    // Pharmacy Department (PHARM)
    { emp_no: 'PYD1016', name: 'Dr. Sravanthi Devi N.', gender: 'Female', div: 'PHARM', dept: 'PHARM', desig: 'Associate Professor', group: 'TEACH', role: 'employee', email: 'sravanthi.pharm@pydah-demo.edu.in', phone: '9848011016', salary: 58000, doj: '2020-02-10', dob: '1987-08-19', city: 'Kakinada' },
    { emp_no: 'PYD1017', name: 'Karthikeya Sharma B.', gender: 'Male', div: 'PHARM', dept: 'PHARM', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'karthik.pharm@pydah-demo.edu.in', phone: '9848011017', salary: 42000, doj: '2022-06-20', dob: '1993-03-17', city: 'Rajahmundry' },
    { emp_no: 'PYD1018', name: 'Bhavani Prasad M.', gender: 'Male', div: 'PHARM', dept: 'PHARM', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'bhavani.pharm@pydah-demo.edu.in', phone: '9848011018', salary: 41000, doj: '2024-01-08', dob: '1995-09-11', city: 'Kakinada' },
    { emp_no: 'PYD1019', name: 'Sireesha Rani K.', gender: 'Female', div: 'PHARM', dept: 'PHARM', desig: 'Lab Technician', group: 'ADMIN_STAFF', role: 'employee', email: 'sireesha.pharm@pydah-demo.edu.in', phone: '9848011019', salary: 23000, doj: '2023-03-01', dob: '1996-04-02', city: 'Pithapuram' },

    // Management & Commerce (DEG)
    { emp_no: 'PYD1020', name: 'Subrahmanyam Sastry V.', gender: 'Male', div: 'DEG', dept: 'MGMT', desig: 'Associate Professor', group: 'TEACH', role: 'employee', email: 'sastry.mgmt@pydah-demo.edu.in', phone: '9848011020', salary: 54000, doj: '2019-07-15', dob: '1983-12-30', city: 'Kakinada' },
    { emp_no: 'PYD1021', name: 'Sailaja Kumari R.', gender: 'Female', div: 'DEG', dept: 'MGMT', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'sailaja.mgmt@pydah-demo.edu.in', phone: '9848011021', salary: 39000, doj: '2022-08-01', dob: '1992-06-14', city: 'Yanam' },
    { emp_no: 'PYD1022', name: 'Chaitanya Krishna P.', gender: 'Male', div: 'DEG', dept: 'MGMT', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'chaitanya.mgmt@pydah-demo.edu.in', phone: '9848011022', salary: 37500, doj: '2024-07-01', dob: '1994-11-23', city: 'Kakinada' },

    // Accounts, Admin & Security
    { emp_no: 'PYD1023', name: 'Venkateswara Rao M.', gender: 'Male', div: 'ENG', dept: 'ADMIN', desig: 'Senior Accountant', group: 'ADMIN_STAFF', role: 'employee', email: 'accounts@pydah-demo.edu.in', phone: '9848011023', salary: 42000, doj: '2019-01-10', dob: '1982-02-28', city: 'Kakinada' },
    { emp_no: 'PYD1024', name: 'Ramakrishna Reddy S.', gender: 'Male', div: 'ENG', dept: 'CAMPUS', desig: 'Security Supervisor', group: 'SUPPORT', role: 'employee', email: 'security.sup@pydah-demo.edu.in', phone: '9848011024', salary: 28000, doj: '2018-11-01', dob: '1980-07-19', city: 'Patavala' },
    { emp_no: 'PYD1025', name: 'Appa Rao Korada', gender: 'Male', div: 'ENG', dept: 'CAMPUS', desig: 'Security Guard', group: 'SUPPORT', role: 'employee', email: 'security.guard@pydah-demo.edu.in', phone: '9848011025', salary: 18500, doj: '2021-05-01', dob: '1988-03-09', city: 'Patavala' },

    // Special lifecycle states for Demo
    // New joiner (Nov 2026)
    { emp_no: 'PYD1026', name: 'Tejaswini Devi A.', gender: 'Female', div: 'ENG', dept: 'CSE', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'tejaswini.cse@pydah-demo.edu.in', phone: '9848011026', salary: 42000, doj: '2026-11-04', dob: '1997-01-12', city: 'Vijayawada' },
    // New joiner with pending salary approval (Dec 2026)
    { emp_no: 'PYD1027', name: 'Rohith Varma J.', gender: 'Male', div: 'PHARM', dept: 'PHARM', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'rohith.pharm@pydah-demo.edu.in', phone: '9848011027', salary: 40000, doj: '2026-12-01', dob: '1996-08-15', city: 'Visakhapatnam', salaryStatus: 'pending_approval' },
    // Resigned / Left employee (Nov 2026)
    { emp_no: 'PYD1028', name: 'Sandeep Kumar Y.', gender: 'Male', div: 'DEG', dept: 'MGMT', desig: 'Assistant Professor', group: 'TEACH', role: 'employee', email: 'sandeep.mgmt@pydah-demo.edu.in', phone: '9848011028', salary: 36000, doj: '2022-04-01', dob: '1992-09-21', city: 'Kakinada', is_active: false, leftDate: '2026-11-25' },
  ];

  const employees = [];
  const employeeByNo = {};
  const userByEmpNo = {};
  const hodUsersByDept = {};

  for (let i = 0; i < employeeFixtures.length; i++) {
    const f = employeeFixtures[i];
    const div = divisionMap[f.div];
    const dept = deptMap[f.dept];
    const desig = desigMap[f.desig];
    const group = groupMap[f.group];
    const dojDate = new Date(`${f.doj}T00:00:00.000Z`);
    const dobDate = new Date(`${f.dob}T00:00:00.000Z`);
    const leftDate = f.leftDate ? new Date(`${f.leftDate}T00:00:00.000Z`) : null;
    const isActive = f.is_active !== undefined ? f.is_active : true;

    const { doc: emp } = await ensureDoc(
      Employee,
      { emp_no: f.emp_no },
      {
        emp_no: f.emp_no,
        employee_name: f.name,
        password: hashedDemoPassword,
        division_id: div._id,
        department_id: dept._id,
        designation_id: desig._id,
        employee_group_id: group._id,
        doj: dojDate,
        dob: dobDate,
        gender: f.gender,
        marital_status: i % 3 === 0 ? 'Single' : 'Married',
        blood_group: ['O+', 'A+', 'B+', 'AB+'][i % 4],
        phone_number: f.phone,
        email: f.email,
        address: `Door No. ${10 + i}-4-${20 + i}, Main Road, ${f.city}, Andhra Pradesh`,
        proposedSalary: f.salary,
        gross_salary: f.salary,
        salary_mode: 'Bank',
        bank_name: ['State Bank of India', 'HDFC Bank', 'ICICI Bank', 'Canara Bank'][i % 4],
        bank_account_no: `30910022${String(1000 + i)}`,
        ifsc_code: ['SBIN0001234', 'HDFC0002345', 'ICIC0003456', 'CNRB0004567'][i % 4],
        pan_number: `ABCPY${String(1000 + i)}K`,
        aadhar_number: `45891234${String(1000 + i)}`,
        uan_number: `10098765${String(1000 + i)}`,
        pf_number: `AP/KKD/0045123/${String(100 + i)}`,
        esi_number: f.salary <= 21000 ? `52001234${String(10 + i)}` : undefined,
        paidLeaves: 12,
        casualLeaves: 12,
        earnedLeaves: 8 + (i % 5),
        compensatoryOffs: i % 4 === 0 ? 1 : 0,
        is_active: isActive,
        leftDate,
        salaryStatus: f.salaryStatus || 'approved',
        salaryApprovedBy: f.salaryStatus === 'pending_approval' ? null : superAdminUser._id,
        salaryApprovedAt: f.salaryStatus === 'pending_approval' ? null : dojDate,
        orgHistory: [
          {
            effectiveFrom: dojDate,
            division_id: div._id,
            department_id: dept._id,
            designation_id: desig._id,
            source: 'hire',
          },
        ],
        salaryHistory: [
          {
            effectiveFrom: dojDate,
            gross_salary: f.salary,
            proposedSalary: f.salary,
            source: 'hire',
          },
        ],
        employmentTenures: [
          {
            joinDate: dojDate,
            leftDate,
            isActive,
          },
        ],
      },
      stats,
      'Employee'
    );

    employees.push(emp);
    employeeByNo[f.emp_no] = emp;

    // Create linked User record for each employee
    const { doc: user } = await ensureDoc(
      User,
      { email: f.email },
      {
        email: f.email,
        password: hashedDemoPassword,
        name: f.name,
        role: f.role,
        roles: [f.role],
        employeeId: f.emp_no,
        employeeRef: emp._id,
        department: dept._id,
        departments: [dept._id],
        scope: f.role === 'hr' || f.role === 'manager' ? 'global' : 'restricted',
        dataScope: f.role === 'hr' || f.role === 'manager' ? 'all' : f.role === 'hod' ? 'department' : 'own',
        divisionMapping: [
          {
            division: div._id,
            departments: [dept._id],
          },
        ],
        isActive,
        createdBy: superAdminUser._id,
      },
      stats,
      'User'
    );

    userByEmpNo[f.emp_no] = user;

    if (f.role === 'hod') {
      hodUsersByDept[f.dept] = user;
      await Department.updateOne({ _id: dept._id }, { $set: { hod: user._id } });
    }
    if (f.role === 'hr' && f.emp_no === 'PYD1002') {
      await Department.updateMany({}, { $set: { hr: user._id } });
    }

    // Assign workspaces based on role
    const wsCodes =
      f.role === 'hod'
        ? ['EMP', 'HOD']
        : f.role === 'hr'
        ? ['EMP', 'HR']
        : ['EMP'];
    for (const code of wsCodes) {
      const ws = workspaceMap[code];
      if (!ws) continue;
      await ensureDoc(
        RoleAssignment,
        { userId: user._id, workspaceId: ws._id },
        {
          userId: user._id,
          workspaceId: ws._id,
          role: f.role === 'hr' ? 'admin' : f.role === 'hod' ? 'manager' : 'member',
          isPrimary: code === 'EMP',
          isActive: true,
          assignedBy: superAdminUser._id,
          scopeConfig:
            code === 'HOD'
              ? { departments: [dept._id], allDepartments: false }
              : { allDepartments: code === 'HR' },
        },
        stats,
        'RoleAssignment'
      );
    }

    await ensureDoc(
      EmployeeHistory,
      { emp_no: f.emp_no, event: 'employee_verified' },
      {
        emp_no: f.emp_no,
        event: 'employee_verified',
        performedBy: superAdminUser._id,
        performedByName: superAdminUser.name,
        details: { division: div.name, department: dept.name, designation: desig.name },
      },
      stats,
      'EmployeeHistory'
    );
  }

  // Assign Sub-Admin workspace
  if (workspaceMap.SUBADMIN) {
    await ensureDoc(
      RoleAssignment,
      { userId: subAdminUser._id, workspaceId: workspaceMap.SUBADMIN._id },
      {
        userId: subAdminUser._id,
        workspaceId: workspaceMap.SUBADMIN._id,
        role: 'admin',
        isPrimary: true,
        isActive: true,
        assignedBy: superAdminUser._id,
        scopeConfig: { allDepartments: true },
      },
      stats,
      'RoleAssignment'
    );
  }

  await ensureDoc(
    UserHistory,
    { userId: superAdminUser._id, event: 'user_created' },
    {
      userId: superAdminUser._id,
      event: 'user_created',
      performedBy: superAdminUser._id,
      details: { source: 'demo_seed' },
    },
    stats,
    'UserHistory'
  );

  return {
    superAdminUser,
    subAdminUser,
    hrUser: userByEmpNo['PYD1002'],
    managerUser: userByEmpNo['PYD1001'],
    hodUsersByDept,
    shiftMap,
    groupMap,
    divisionMap,
    deptMap,
    desigMap,
    masterMap,
    employees,
    employeeByNo,
    userByEmpNo,
  };
}

module.exports = { seedOrgAndEmployees, DEMO_PASSWORD };
