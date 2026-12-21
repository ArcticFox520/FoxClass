import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCourseForm,
  validateSemesterForm,
  validateSourceLogin,
} from '../src/app/form-validation.js';

test('source login reports every missing required field for an action', () => {
  assert.deepEqual(
    validateSourceLogin({ action: 'password', username: '', password: '', usernameLabel: '手机号或账号' }),
    { username: '请填写手机号或账号', password: '请填写密码' },
  );
  assert.deepEqual(
    validateSourceLogin({ action: 'sms', username: '', code: '', usernameLabel: '手机号' }),
    { username: '请填写手机号', code: '请填写短信验证码' },
  );
  assert.deepEqual(
    validateSourceLogin({ action: 'request-code', username: '  ', usernameLabel: '学号' }),
    { username: '请填写学号' },
  );
  assert.deepEqual(
    validateSourceLogin({ action: 'password', username: 'u', password: 'p' }),
    {},
  );
});

test('course validation marks every missing field at once and names its label', () => {
  const errors = validateCourseForm({
    title: '',
    totalWeeks: 20,
    meetings: [
      { dayOfWeek: '', startPeriod: '', span: '', startWeek: '', endWeek: '', weekParity: 'all' },
      { dayOfWeek: 2, startPeriod: 3, span: 2, startWeek: 21, endWeek: 22, weekParity: 'all' },
      { dayOfWeek: 3, startPeriod: 3, span: 2, startWeek: 18, endWeek: 15, weekParity: 'all' },
    ],
  });
  assert.equal(errors.title, '请填写课程标题');
  assert.equal(errors['m.0.dayOfWeek'], '请选择上课安排 1 的星期');
  assert.equal(errors['m.0.startPeriod'], '请填写上课安排 1 的开始节次');
  assert.equal(errors['m.0.span'], '请填写上课安排 1 的连续节数');
  assert.equal(errors['m.0.startWeek'], '请填写上课安排 1 的起始周');
  assert.equal(errors['m.0.endWeek'], '请填写上课安排 1 的结束周');
  assert.equal(errors['m.1.startWeek'], '上课安排 2 的起始周不能超过本学期总周数（20）');
  assert.equal(errors['m.1.endWeek'], '上课安排 2 的结束周不能超过本学期总周数（20）');
  assert.equal(errors['m.2.endWeek'], '上课安排 3 的结束周不能早于起始周');
});

test('semester validation reports missing name/date/weeks together and checks Monday', () => {
  assert.deepEqual(validateSemesterForm({ name: '', startDate: '', totalWeeks: '' }), {
    name: '请填写学期名称',
    startDate: '请选择第 1 周周一',
    totalWeeks: '请填写总周数',
  });
  const sunday = validateSemesterForm({
    name: '2026-2027-1',
    startDate: '2026-09-06',
    totalWeeks: 20,
  });
  assert.equal(sunday.startDate, '第 1 周周一必须是周一');
  assert.deepEqual(
    validateSemesterForm({ name: '2026-2027-1', startDate: '2026-09-07', totalWeeks: '20' }),
    {},
  );
});
