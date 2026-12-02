require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

async function checkHrmsAttendance() {
    const hrmsUri = process.env.HRMS_MONGODB_URI;
    const hrmsConn = await mongoose.createConnection(hrmsUri).asPromise();

    const AttendanceDaily = hrmsConn.model('AttendanceDaily', new mongoose.Schema({}, { collection: 'attendancedailies', strict: false }));
    const AttendanceRawLog = hrmsConn.model('AttendanceRawLog', new mongoose.Schema({}, { collection: 'attendancerawlogs', strict: false }));
    const Employee = hrmsConn.model('Employee', new mongoose.Schema({}, { collection: 'employees', strict: false }));

    const emp = await Employee.findOne({ emp_no: '630' }).lean();
    console.log('Employee 630:', {
        _id: emp?._id,
        emp_no: emp?.emp_no,
        first_name: emp?.first_name,
        last_name: emp?.last_name,
        is_active: emp?.is_active,
        shift_id: emp?.shift_id,
        department_id: emp?.department_id,
        division_id: emp?.division_id,
        created_at: emp?.createdAt,
        updated_at: emp?.updatedAt
    });

    const rawLogs = await AttendanceRawLog.find({
        employeeNumber: '630',
        date: { $in: ['2026-11-12', '2026-11-13', '2026-11-14'] }
    }).sort({ timestamp: 1 }).lean();

    console.log(`\nAttendanceRawLog for 630 on Nov 12-14: (${rawLogs.length})`);
    rawLogs.forEach(r => {
        console.log(`- Date: ${r.date}, Type: ${r.type}, SubType: ${r.subType}, Time: ${r.timestamp}`);
    });

    const dailies = await AttendanceDaily.find({
        employeeNumber: '630',
        date: { $in: ['2026-11-12', '2026-11-13', '2026-11-14'] }
    }).lean();

    console.log(`\nAttendanceDaily for 630 on Nov 12-14: (${dailies.length})`);
    dailies.forEach(d => {
        console.log(`- Date: ${d.date}, Status: ${d.status}, In: ${d.inTime}, Out: ${d.outTime}, TotalDuty: ${d.totalDutyMinutes}, Shifts: ${JSON.stringify(d.shifts)}`);
    });

    await hrmsConn.close();
}

checkHrmsAttendance().catch(console.error);
