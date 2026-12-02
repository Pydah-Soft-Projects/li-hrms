require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');

async function testSingleShift() {
    const mongoUri = process.env.MONGODB_URI;
    await mongoose.connect(mongoUri);

    const { getProcessingModeForEmployeeNumber } = require('../backend/attendance/services/processingModeResolutionService');
    const singleShiftService = require('../backend/attendance/services/singleShiftProcessingService');

    const mode = await getProcessingModeForEmployeeNumber('630');
    console.log('Processing Mode for 630:', mode);

    const result = await singleShiftService.processDailyAttendance('630', '2026-11-13');
    console.log('Calculation Result:', JSON.stringify(result, null, 2));

    await mongoose.disconnect();
}

testSingleShift().catch(console.error);
