require('dotenv').config({ path: require('path').resolve(__dirname, '../../biometric/.env') });
const mongoose = require('mongoose');

async function checkEmployee630() {
    const biometricUri = process.env.MONGODB_URI;
    const hrmsUri = process.env.HRMS_MONGODB_URI;

    console.log('Connecting to Biometric DB...');
    const bioConn = await mongoose.createConnection(biometricUri).asPromise();
    console.log('Connected to Biometric DB.');

    console.log('Connecting to HRMS DB...');
    const hrmsConn = await mongoose.createConnection(hrmsUri).asPromise();
    console.log('Connected to HRMS DB.');

    // 1. Check AttendanceLog in biometric_logs
    const bioLogSchema = new mongoose.Schema({}, { collection: 'attendancelogs', strict: false });
    const AttendanceLog = bioConn.model('AttendanceLog', bioLogSchema);

    // Also check collection name case: 'attendancelogs' vs 'AttendanceLog'
    const bioCollections = await bioConn.db.listCollections().toArray();
    console.log('Biometric collections:', bioCollections.map(c => c.name));

    // Search variants for 630
    const empVariants = ['630', 630, '0630', 'EMP630', '00630'];
    const startNov13 = new Date('2026-11-12T18:30:00.000Z'); // IST 00:00:00 Nov 13
    const endNov13 = new Date('2026-11-13T18:30:00.000Z');   // IST 23:59:59 Nov 13

    // Also broad UTC range
    const broadStart = new Date('2026-11-12T00:00:00.000Z');
    const broadEnd = new Date('2026-11-14T23:59:59.999Z');

    const logs = await AttendanceLog.find({
        employeeId: { $in: empVariants },
        timestamp: { $gte: broadStart, $lte: broadEnd }
    }).sort({ timestamp: 1 }).lean();

    console.log(`\nFound ${logs.length} biometric logs around Nov 13 for variants:`, empVariants);
    logs.forEach(l => {
        console.log(`- ID: ${l.employeeId}, Time: ${new Date(l.timestamp).toISOString()} (Local/IST: ${new Date(l.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}), Type: ${l.logType}, Raw: ${l.rawType}, Device: ${l.deviceId}`);
    });

    // If 0 logs, let's search for ANY log for 630 in biometric DB to see recent logs
    if (logs.length === 0) {
        const anyLog = await AttendanceLog.find({ employeeId: { $in: empVariants } }).sort({ timestamp: -1 }).limit(5).lean();
        console.log(`\nAny recent logs for 630 in biometric DB (${anyLog.length}):`);
        anyLog.forEach(l => {
            console.log(`- Time: ${new Date(l.timestamp).toISOString()}, Device: ${l.deviceId}`);
        });
    }

    // 2. Check Employee in HRMS DB
    const empSchema = new mongoose.Schema({}, { collection: 'employees', strict: false });
    const Employee = hrmsConn.model('Employee', empSchema);

    const employee = await Employee.findOne({
        $or: [
            { emp_no: '630' },
            { emp_no: 630 },
            { emp_no: '0630' },
            { biometric_id: '630' },
            { biometric_id: 630 }
        ]
    }).lean();

    console.log('\nEmployee 630 in HRMS:');
    if (employee) {
        console.log(`- Name: ${employee.first_name || ''} ${employee.last_name || ''} (${employee.emp_no})`);
        console.log(`- _id: ${employee._id}`);
        console.log(`- is_active: ${employee.is_active}`);
        console.log(`- shift_id: ${employee.shift_id}`);
        console.log(`- department_id: ${employee.department_id}`);
        console.log(`- division_id: ${employee.division_id}`);
        console.log(`- DOJ: ${employee.date_of_joining}`);
    } else {
        console.log('Employee 630 NOT FOUND in HRMS DB!');
    }

    // 3. Check Attendance collection in HRMS DB
    const attSchema = new mongoose.Schema({}, { collection: 'attendances', strict: false });
    const Attendance = hrmsConn.model('Attendance', attSchema);

    const hrmsAttList = await Attendance.find({
        $or: [
            { employee_id: employee?._id },
            { emp_no: '630' },
            { employee_no: '630' }
        ],
        date: { $gte: broadStart, $lte: broadEnd }
    }).lean();

    console.log(`\nAttendance records in HRMS around Nov 13 (${hrmsAttList.length}):`);
    hrmsAttList.forEach(a => {
        console.log(JSON.stringify(a, null, 2));
    });

    await bioConn.close();
    await hrmsConn.close();
}

checkEmployee630().catch(err => {
    console.error('Error:', err);
    process.exit(1);
});
