const EmployeeApplication = require('../../employee-applications/model/EmployeeApplication');
const EmployeeUpdateApplication = require('../../employee-updates/model/EmployeeUpdateApplication');
const PromotionTransferRequest = require('../../promotions-transfers/model/PromotionTransferRequest');
const ResignationRequest = require('../../resignations/model/ResignationRequest');
const Asset = require('../../assets/model/Asset');
const AssetAssignment = require('../../assets/model/AssetAssignment');
const Complaint = require('../../complaints/model/Complaint');
const SmsTemplate = require('../../communications/model/SmsTemplate');
const CommunicationLog = require('../../communications/model/CommunicationLog');
const Notification = require('../../notifications/model/Notification');
const MobileSession = require('../../mobile-analytics/model/MobileSession');
const LoginAudit = require('../../authentication/model/LoginAudit');
const { ensureDoc, makeIstDate } = require('./utils');

async function seedOperationsAndSelfService(stats, ctx) {
  const {
    superAdminUser,
    hrUser,
    divisionMap,
    deptMap,
    desigMap,
    groupMap,
    employeeByNo,
    userByEmpNo,
    workspaceMap,
  } = ctx;

  // 1. Employee Applications (Onboarding pipeline)
  const appSpecs = [
    { emp_no: 'PYD2001', name: 'Kalyani Devi M.', div: 'ENG', dept: 'CSE', desig: 'Assistant Professor', salary: 43000, status: 'pending', phone: '9848022001', email: 'kalyani.app@pydah-demo.edu.in' },
    { emp_no: 'PYD2002', name: 'Vamsi Krishna T.', div: 'ENG', dept: 'ECE', desig: 'Lab Technician', salary: 24000, status: 'verified', phone: '9848022002', email: 'vamsi.app@pydah-demo.edu.in' },
    { emp_no: 'PYD2003', name: 'Deepika Rani S.', div: 'PHARM', dept: 'PHARM', desig: 'Assistant Professor', salary: 41000, status: 'pending', phone: '9848022003', email: 'deepika.app@pydah-demo.edu.in' },
    { emp_no: 'PYD2004', name: 'Manoj Kumar B.', div: 'DEG', dept: 'MGMT', desig: 'Assistant Professor', salary: 38000, status: 'rejected', phone: '9848022004', email: 'manoj.app@pydah-demo.edu.in' },
  ];

  for (const a of appSpecs) {
    await ensureDoc(
      EmployeeApplication,
      { emp_no: a.emp_no },
      {
        emp_no: a.emp_no,
        employee_name: a.name,
        division_id: divisionMap[a.div]._id,
        department_id: deptMap[a.dept]._id,
        designation_id: desigMap[a.desig]._id,
        employee_group_id: groupMap.TEACH._id,
        proposedSalary: a.salary,
        phone_number: a.phone,
        email: a.email,
        status: a.status,
        applicationType: 'new',
        createdBy: hrUser._id,
        verifiedBy: a.status === 'verified' ? hrUser._id : null,
        rejectedBy: a.status === 'rejected' ? superAdminUser._id : null,
      },
      stats,
      'EmployeeApplication'
    );
  }

  // 2. Employee Update Applications
  const emp1009 = employeeByNo['PYD1009'];
  const emp1016 = employeeByNo['PYD1016'];
  await ensureDoc(
    EmployeeUpdateApplication,
    { employeeId: emp1009._id, type: 'bank' },
    {
      employeeId: emp1009._id,
      emp_no: emp1009.emp_no,
      type: 'bank',
      status: 'pending',
      requestedChanges: { bank_name: 'HDFC Bank', bank_account_no: '5010044556677', ifsc_code: 'HDFC0002345' },
      createdBy: userByEmpNo['PYD1009']._id,
    },
    stats,
    'EmployeeUpdateApplication'
  );
  await ensureDoc(
    EmployeeUpdateApplication,
    { employeeId: emp1016._id, type: 'profile' },
    {
      employeeId: emp1016._id,
      emp_no: emp1016.emp_no,
      type: 'profile',
      status: 'approved',
      requestedChanges: { phone_number: '9848011016', marital_status: 'Married' },
      createdBy: userByEmpNo['PYD1016']._id,
      approvedBy: hrUser._id,
    },
    stats,
    'EmployeeUpdateApplication'
  );

  // 3. Promotion & Transfer Requests
  const emp1008 = employeeByNo['PYD1008'];
  const emp1014 = employeeByNo['PYD1014'];
  await ensureDoc(
    PromotionTransferRequest,
    { employeeId: emp1008._id, requestType: 'promotion' },
    {
      requestType: 'promotion',
      employeeId: emp1008._id,
      emp_no: emp1008.emp_no,
      division_id: emp1008.division_id,
      department_id: emp1008.department_id,
      previousDesignationId: desigMap['Assistant Professor']._id,
      proposedDesignationId: desigMap['Associate Professor']._id,
      previousSalary: 46000,
      proposedSalary: 56000,
      effectiveDate: new Date('2027-01-01T00:00:00.000Z'),
      reason: 'Ph.D. completion and 5 years teaching excellence',
      status: 'pending',
      requestedBy: userByEmpNo['PYD1004']._id,
    },
    stats,
    'PromotionTransferRequest'
  );
  await ensureDoc(
    PromotionTransferRequest,
    { employeeId: emp1014._id, requestType: 'increment' },
    {
      requestType: 'increment',
      employeeId: emp1014._id,
      emp_no: emp1014.emp_no,
      division_id: emp1014.division_id,
      department_id: emp1014.department_id,
      previousSalary: 43000,
      proposedSalary: 46500,
      effectiveDate: new Date('2026-11-01T00:00:00.000Z'),
      reason: 'Annual performance appraisal increment',
      status: 'approved',
      requestedBy: hrUser._id,
    },
    stats,
    'PromotionTransferRequest'
  );

  // 4. Resignation Requests
  const emp1028 = employeeByNo['PYD1028'];
  const emp1022 = employeeByNo['PYD1022'];
  await ensureDoc(
    ResignationRequest,
    { employeeId: emp1028._id },
    {
      employeeId: emp1028._id,
      emp_no: emp1028.emp_no,
      division_id: emp1028.division_id,
      department_id: emp1028.department_id,
      requestType: 'resignation',
      leftDate: new Date('2026-11-25T00:00:00.000Z'),
      reason: 'Relocating to Hyderabad for higher studies',
      status: 'approved',
      requestedBy: userByEmpNo['PYD1028']._id,
    },
    stats,
    'ResignationRequest'
  );
  await ensureDoc(
    ResignationRequest,
    { employeeId: emp1022._id },
    {
      employeeId: emp1022._id,
      emp_no: emp1022.emp_no,
      division_id: emp1022.division_id,
      department_id: emp1022.department_id,
      requestType: 'resignation',
      leftDate: new Date('2027-01-05T00:00:00.000Z'),
      reason: 'Personal family commitments',
      status: 'pending',
      requestedBy: userByEmpNo['PYD1022']._id,
    },
    stats,
    'ResignationRequest'
  );

  // 5. Assets & AssetAssignments
  const assetSpecs = [
    { name: 'Dell Latitude 5440 Laptop #PYD-LT-01', details: 'i5 13th Gen, 16GB RAM, 512GB SSD', price: 68000, status: 'assigned', empNo: 'PYD1002' },
    { name: 'HP ProBook 450 G10 #PYD-LT-02', details: 'i7 13th Gen, 16GB RAM, 1TB SSD', price: 78000, status: 'assigned', empNo: 'PYD1004' },
    { name: 'Epson EB-X51 Classroom Projector #PYD-PRJ-04', details: '3800 Lumens XGA Projector', price: 36000, status: 'assigned', empNo: 'PYD1011' },
    { name: 'Samsung Galaxy Tab A9+ #PYD-TAB-07', details: 'Lab Attendance Tablet', price: 21000, status: 'available', returnedByEmpNo: 'PYD1028' },
    { name: 'Zebra ZC300 ID Card Printer #PYD-IDP-01', details: 'HR Campus ID Printing Unit', price: 92000, status: 'available' },
  ];

  for (const as of assetSpecs) {
    const { doc: assetDoc } = await ensureDoc(
      Asset,
      { name: as.name },
      {
        name: as.name,
        details: as.details,
        price: as.price,
        visibilityScope: 'universal',
        status: as.status,
        isActive: true,
        createdBy: hrUser._id,
      },
      stats,
      'Asset'
    );

    if (as.empNo) {
      const emp = employeeByNo[as.empNo];
      await ensureDoc(
        AssetAssignment,
        { asset: assetDoc._id, employee: emp._id, status: 'assigned' },
        {
          asset: assetDoc._id,
          employee: emp._id,
          division_id: emp.division_id,
          department_id: emp.department_id,
          status: 'assigned',
          assignedAt: new Date('2026-08-10T10:00:00.000Z'),
          issuedBy: hrUser._id,
          assignmentNotes: 'Issued for academic/administrative duties',
        },
        stats,
        'AssetAssignment'
      );
    }

    if (as.returnedByEmpNo) {
      const emp = employeeByNo[as.returnedByEmpNo];
      await ensureDoc(
        AssetAssignment,
        { asset: assetDoc._id, employee: emp._id, status: 'returned' },
        {
          asset: assetDoc._id,
          employee: emp._id,
          division_id: emp.division_id,
          department_id: emp.department_id,
          status: 'returned',
          assignedAt: new Date('2025-07-01T10:00:00.000Z'),
          returnedAt: new Date('2026-11-24T16:00:00.000Z'),
          issuedBy: hrUser._id,
          returnedBy: hrUser._id,
          assignmentNotes: 'Issued for lab duty',
          returnNotes: 'Returned in good condition during exit clearance',
        },
        stats,
        'AssetAssignment'
      );
    }
  }

  // 6. HR Complaints
  const complaintSpecs = [
    { empNo: 'PYD1011', type: 'ATTENDANCE', remarks: 'Biometric punch on Nov 19 morning did not sync from Block-B terminal', status: 'approved' },
    { empNo: 'PYD1015', type: 'PAYROLL', remarks: 'OT hours from Nov 22 lab maintenance missing in draft paysheet', status: 'hod_approved' },
    { empNo: 'PYD1019', type: 'FACILITY', remarks: 'Pharmacology lab biometric reader needs cleaning/recalibration', status: 'pending' },
  ];
  for (const c of complaintSpecs) {
    const emp = employeeByNo[c.empNo];
    const usr = userByEmpNo[c.empNo];
    await ensureDoc(
      Complaint,
      { employeeId: emp._id, complaintType: c.type, remarks: c.remarks },
      {
        employeeId: emp._id,
        emp_no: emp.emp_no,
        employeeName: emp.employee_name,
        complaintType: c.type,
        remarks: c.remarks,
        division_id: emp.division_id,
        department_id: emp.department_id,
        status: c.status,
        appliedBy: usr._id,
      },
      stats,
      'Complaint'
    );
  }

  // 7. SmsTemplate & CommunicationLog
  const { doc: smsTpl } = await ensureDoc(
    SmsTemplate,
    { template_name: 'Monthly Payslip Ready Notification' },
    {
      template_name: 'Monthly Payslip Ready Notification',
      category: 'PAYROLL',
      channel: 'BOTH',
      body: 'Dear Staff, your salary payslip for {{month}} is now available on the HRMS portal.',
      is_active: true,
      created_by: hrUser._id,
    },
    stats,
    'SmsTemplate'
  );

  await ensureDoc(
    CommunicationLog,
    { template_id: smsTpl._id, recipient_type: 'ALL' },
    {
      channel: 'POPUP',
      recipient_type: 'ALL',
      template_id: smsTpl._id,
      message: 'Dear Staff, November 2026 payslips are now published in your Employee Portal.',
      status: 'SENT',
      recipients: [
        { employee_id: employeeByNo['PYD1007']._id, user_id: userByEmpNo['PYD1007']._id, popup_status: 'SENT', sms_status: 'NOT_APPLICABLE' },
        { employee_id: employeeByNo['PYD1016']._id, user_id: userByEmpNo['PYD1016']._id, popup_status: 'SENT', sms_status: 'NOT_APPLICABLE' },
      ],
      created_by: hrUser._id,
    },
    stats,
    'CommunicationLog'
  );

  // 8. Notifications
  const notifSpecs = [
    { user: hrUser, module: 'leave', eventType: 'leave_applied', title: 'New Leave Request', message: 'Dr. Sravanthi Devi N. (PYD1016) applied for 3 days EL (Dec 14-16).', priority: 'high', isRead: false },
    { user: hrUser, module: 'employee_application', eventType: 'application_submitted', title: 'New Onboarding Application', message: 'Kalyani Devi M. (PYD2001) application awaiting verification.', priority: 'medium', isRead: false },
    { user: userByEmpNo['PYD1007'], module: 'loan', eventType: 'emi_deducted', title: 'Loan EMI Processed', message: 'EMI of Rs. 10,000 for Loan #2026001 processed in Nov 2026 payroll.', priority: 'low', isRead: true },
    { user: userByEmpNo['PYD1008'], module: 'promotion_transfer', eventType: 'promotion_submitted', title: 'Promotion Proposal Submitted', message: 'HOD CSE submitted your promotion proposal to Associate Professor.', priority: 'medium', isRead: false },
  ];
  for (const n of notifSpecs) {
    await ensureDoc(
      Notification,
      { recipientUserId: n.user._id, title: n.title },
      {
        recipientUserId: n.user._id,
        workspaceId: workspaceMap.EMP?._id || null,
        module: n.module,
        eventType: n.eventType,
        title: n.title,
        message: n.message,
        priority: n.priority,
        isRead: n.isRead,
        readAt: n.isRead ? new Date() : null,
        createdBy: superAdminUser._id,
      },
      stats,
      'Notification'
    );
  }

  // 9. MobileSession & LoginAudit
  const mobileEmpNos = ['PYD1007', 'PYD1008', 'PYD1013', 'PYD1016', 'PYD1020'];
  for (let i = 0; i < mobileEmpNos.length; i++) {
    const emp = employeeByNo[mobileEmpNos[i]];
    const usr = userByEmpNo[mobileEmpNos[i]];
    const start = makeIstDate('2026-12-07', `09:0${i}`);
    const end = makeIstDate('2026-12-07', `09:1${i}`);
    await ensureDoc(
      MobileSession,
      { userId: usr._id, date: '2026-12-07' },
      {
        userId: usr._id,
        userType: 'employee',
        emp_no: emp.emp_no,
        userName: emp.employee_name,
        date: '2026-12-07',
        sessionStart: start,
        sessionEnd: end,
        durationSeconds: 600,
        platform: i % 2 === 0 ? 'android' : 'ios',
        appVersion: '2.4.0',
      },
      stats,
      'MobileSession'
    );
  }

  await ensureDoc(
    LoginAudit,
    { userId: superAdminUser._id, platform: 'web' },
    {
      userId: superAdminUser._id,
      userType: 'user',
      email: superAdminUser.email,
      success: true,
      platform: 'web',
      ipAddress: '127.0.0.1',
    },
    stats,
    'LoginAudit'
  );
}

module.exports = { seedOperationsAndSelfService };
