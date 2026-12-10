import fs from 'fs';
const BASE_URL = 'http://localhost:3000'; // তোমার NestJS পোর্ট দাও
const data = JSON.parse(fs.readFileSync('./Night_Watch_Night_0.json', 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendEvent(delivery) {
    const res = await fetch(`${BASE_URL}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(delivery.event),
    });

    const actualBody = await res.json();
    const seq = delivery.event.seq;
    const type = delivery.event.type;

    // explanation ছাড়া বাকি সব ফিল্ড চেক করা হচ্ছে
    const expected = { ...delivery.body };
    const actual = { ...actualBody };
    delete expected.explanation;
    delete actual.explanation;

    const isStatusOk = res.status === delivery.status;
    const isBodyOk = JSON.stringify(actual) === JSON.stringify(expected);

    if (isStatusOk && isBodyOk) {
        console.log(`✅ [seq ${seq}] ${type} -> PASSED`);
    } else {
        console.log(`❌ [seq ${seq}] ${type} -> FAILED`);
        console.log('   Expected:', delivery.status, JSON.stringify(expected));
        console.log('   Actual  :', res.status, JSON.stringify(actual));
    }
}

async function runTests() {
    // ১. Health Check
    const health = await fetch(`${BASE_URL}/health`);
    console.log('Health Check:', health.status, await health.json());
    console.log('-----------------------------------');

    // ২. Deliveries রান করা (ooo ওয়েভগুলো একসাথে ফায়ার হবে)
    const deliveries = data.deliveries;
    let i = 0;

    while (i < deliveries.length) {
        if (deliveries[i].wave === 'ooo') {
            const wavePromises = [];
            // পরপর থাকা সব ooo ইভেন্ট ২০ms গ্যাপে একসাথে পাঠানো হচ্ছে
            while (i < deliveries.length && deliveries[i].wave === 'ooo') {
                wavePromises.push(sendEvent(deliveries[i]));
                await sleep(20);
                i++;
            }
            await Promise.all(wavePromises);
        } else {
            await sendEvent(deliveries[i]);
            i++;
        }
    }
}

runTests();