// 포커의 홀덤 엔진은 난수를 넣어 주지 않았을 때만 Node.js의 crypto를 찾는다. 우리는 늘 넣어 주므로 여기 오면 고장이다.
export const randomBytes = () => { throw new Error('randomProvider is required'); };
