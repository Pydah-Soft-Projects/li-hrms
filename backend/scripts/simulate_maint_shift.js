require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

async function simulateMaintGeneral() {
    await mongoose.connect(process.env.MONGODB_URI);

    const Shift = require('../backend/shifts/model/Shift');
    const { resolveShiftPresence } = require('../backend/attendance/services/shiftPresenceResolutionService');

    // Find MAINT-GENERAL shift
    const maintShift = await Shift.findOne({ name: /MAINT-GENERAL/i }).lean();
    console.log('MAINT-GENERAL Shift:', {
        _id: maintShift?._id,
        name: maintShift?.name,
        startTime: maintShift?.startTime,
        endTime: maintShift?.endTime,
        duration: maintShift?.duration,
        halfDayHours: maintShift?.halfDayHours,
        minHoursHalfDay: maintShift?.minHoursHalfDay,
        minHoursFullDay: maintShift?.minHoursFullDay,
    });

    // In: 12:24:39, Out: 17:32:02
    // Duration: 5.12 hours (307.4 minutes)
    const inTime = new Date('2026-11-13T06:54:39.000Z'); // 12:24:39 IST
    const outTime = new Date('2026-11-13T12:02:02.000Z'); // 17:32:02 IST
    const durationMinutes = Math.round((outTime - inTime) / (60 * 1000));
    const workingHours = durationMinutes / 60;

    console.log(`\nPunches: In ${inTime.toISOString()} to Out ${outTime.toISOString()}`);
    console.log(`Duration: ${durationMinutes} minutes (${workingHours.toFixed(2)} hours)`);

    // Test resolveShiftPresence
    const presence = await resolveShiftPresence({
        employeeNumber: '630',
        date: '2026-11-13',
        shift: maintShift,
        inTime,
        outTime,
        workingHours,
        durationMinutes,
        punchHours: workingHours
    });

    console.log('\nPresence Resolution Result:', presence);

    await mongoose.disconnect();
}

simulateMaintGeneral().catch(console.error);
