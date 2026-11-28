import { readFileSync, writeFileSync } from 'node:fs';

const number = Number(process.env.GITHUB_RUN_NUMBER);
if (!/^[1-9][0-9]*$/.test(process.env.GITHUB_RUN_NUMBER ?? '') || !Number.isInteger(number) || number < 1 || number >= 2100000000) {
  throw new Error('Expected a valid GitHub run number for Android versionCode');
}
const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'));
const core = expo.version;
if (typeof core !== 'string' || !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(core)) {
  throw new Error('Expected MAJOR.MINOR.PATCH in app.json');
}
const version = `${core}-preview.${number}`;
if (process.argv[2] === '--version') {
  console.log(version);
  process.exit(0);
}

const file = 'android/app/build.gradle';
let contents = readFileSync(file, 'utf8');
const defaultCode = /^        versionCode 1$/m;
const defaultName = /^        versionName "[^"]+"$/gm;
const debugSign = /^            signingConfig signingConfigs\.debug$/gm;
if (!defaultCode.test(contents) || [...contents.matchAll(defaultName)].length !== 1 || [...contents.matchAll(debugSign)].length !== 2) {
  throw new Error('Unexpected Expo Android template; check release signing before continuing');
}
let index = 0;
contents = contents.replace(defaultCode, `        versionCode ${number}`)
  .replace(defaultName, `        versionName "${version}"`)
  .replace(debugSign, match => ++index === 2 ? '            // CI signs the unsigned release APK after packaging.' : match);
writeFileSync(file, contents);
