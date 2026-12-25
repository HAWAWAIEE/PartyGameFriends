// 빌드에 실제로 들어간 라이브러리의 이름, 버전, 라이선스 글을 모은다. 손으로 적은 목록이 아니라 묶인 파일에서 찾는다.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { APP, SOURCE } from '../src/app/name.ts';

/** 패키지에 라이선스 파일이 없으면, 그 소스에 적힌 저작권과 표준 글을 쓴다 */
const MIT = (who: string) => `The MIT License (MIT)\n\nCopyright (c) ${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const MISSING: Record<string, string> = { 'qrcode-generator': MIT('2009 Kazuhiko Arase') };
/** AGPL-3.0과 함께 나눠 줄 수 있는 것만. 새 라이브러리의 라이선스가 여기 없으면 빌드가 멈춘다 */
const FINE = ['MIT', 'Apache-2.0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD'];

export function packagesIn(inputs: string[]): { name: string; version: string; license: string; text: string }[] {
  const names = [...new Set(inputs.flatMap(f => f.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/)?.[1] ?? []))].sort();
  return names.map(name => {
    const dir = `node_modules/${name}`, { version, license } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { version: string; license: string }, files = readdirSync(dir).filter(f => /^(licen[cs]e|notice)/i.test(f));
    const text = files.map(f => readFileSync(`${dir}/${f}`, 'utf8').trim()).join('\n\n') || MISSING[name];
    if (!text || !FINE.includes(license)) throw new Error(`라이선스를 확인해 주세요: ${name} ${license}`); return { name, version, license, text };
  });
}
export function notices(inputs: string[]): string {
  const own = existsSync('LICENSE') ? readFileSync('LICENSE', 'utf8').trim() : ''; if (!own.includes('AFFERO')) throw new Error('LICENSE 파일이 없다');
  return [`${APP}\nCopyright (C) 2026 HAWAWAIEE\n소스 코드: ${SOURCE}`, ...packagesIn(inputs).map(p => `${p.name} ${p.version} (${p.license})\n\n${p.text}`), own].join(`\n\n${'='.repeat(40)}\n\n`) + '\n';
}
