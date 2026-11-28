import { readFileSync, writeFileSync } from 'node:fs';

const number = Number(process.env.GITHUB_RUN_NUMBER);
if (!Number.isInteger(number) || number < 1 || number >= 2100000000) {
  throw new Error('Expected a valid GitHub run number for Android versionCode');
}
const file = 'android/app/build.gradle';
let contents = readFileSync(file, 'utf8');
const defaultCode = /^        versionCode 1$/m;
const debugSign = /^            signingConfig signingConfigs\.debug$/gm;
if (!defaultCode.test(contents) || [...contents.matchAll(debugSign)].length !== 2) {
  throw new Error('Unexpected Expo Android template; check release signing before continuing');
}
let index = 0;
contents = contents.replace(defaultCode, `        versionCode ${number}`)
  .replace(debugSign, match => ++index === 2 ? '            // CI signs the unsigned release APK after packaging.' : match);
writeFileSync(file, contents);
