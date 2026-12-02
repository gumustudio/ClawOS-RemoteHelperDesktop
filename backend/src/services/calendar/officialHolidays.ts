export type OfficialHolidayKind = 'holiday' | 'workday';

export interface OfficialHolidayDay {
  date: string;
  name: string;
  kind: OfficialHolidayKind;
}

export interface OfficialHolidaySource {
  year: number;
  authority: '国务院办公厅';
  documentNumber: string;
  publishedAt: string;
  title: string;
  url: string;
}

export interface OfficialHolidayYear extends OfficialHolidaySource {
  days: OfficialHolidayDay[];
}

function dateRange(start: string, end: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cursor <= last) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function holiday(name: string, start: string, end = start): OfficialHolidayDay[] {
  return dateRange(start, end).map((date) => ({ date, name, kind: 'holiday' }));
}

function workday(name: string, ...dates: string[]): OfficialHolidayDay[] {
  return dates.map((date) => ({ date, name, kind: 'workday' }));
}

/**
 * 国务院办公厅年度放假通知的结构化版本。
 * 只录入已经正式公布的日期，不根据历法或历史规律推算未来安排。
 */
export const OFFICIAL_HOLIDAY_YEARS: OfficialHolidayYear[] = [
  {
    year: 2024,
    authority: '国务院办公厅',
    documentNumber: '国办发明电〔2023〕7号',
    publishedAt: '2023-10-25',
    title: '国务院办公厅关于2024年部分节假日安排的通知',
    url: 'https://www.gov.cn/zhengce/content/202310/content_6911527.htm',
    days: [
      ...holiday('元旦', '2024-01-01'),
      ...holiday('春节', '2024-02-10', '2024-02-17'),
      ...workday('春节', '2024-02-04', '2024-02-18'),
      ...holiday('清明节', '2024-04-04', '2024-04-06'),
      ...workday('清明节', '2024-04-07'),
      ...holiday('劳动节', '2024-05-01', '2024-05-05'),
      ...workday('劳动节', '2024-04-28', '2024-05-11'),
      ...holiday('端午节', '2024-06-10'),
      ...holiday('中秋节', '2024-09-15', '2024-09-17'),
      ...workday('中秋节', '2024-09-14'),
      ...holiday('国庆节', '2024-10-01', '2024-10-07'),
      ...workday('国庆节', '2024-09-29', '2024-10-12'),
    ],
  },
  {
    year: 2025,
    authority: '国务院办公厅',
    documentNumber: '国办发明电〔2024〕12号',
    publishedAt: '2024-11-12',
    title: '国务院办公厅关于2025年部分节假日安排的通知',
    url: 'https://www.gov.cn/zhengce/zhengceku/202411/content_6986383.htm',
    days: [
      ...holiday('元旦', '2025-01-01'),
      ...holiday('春节', '2025-01-28', '2025-02-04'),
      ...workday('春节', '2025-01-26', '2025-02-08'),
      ...holiday('清明节', '2025-04-04', '2025-04-06'),
      ...holiday('劳动节', '2025-05-01', '2025-05-05'),
      ...workday('劳动节', '2025-04-27'),
      ...holiday('端午节', '2025-05-31', '2025-06-02'),
      ...holiday('国庆节、中秋节', '2025-10-01', '2025-10-08'),
      ...workday('国庆节、中秋节', '2025-09-28', '2025-10-11'),
    ],
  },
  {
    year: 2026,
    authority: '国务院办公厅',
    documentNumber: '国办发明电〔2025〕7号',
    publishedAt: '2025-11-04',
    title: '国务院办公厅关于2026年部分节假日安排的通知',
    url: 'https://www.gov.cn/zhengce/content/202511/content_7047090.htm',
    days: [
      ...holiday('元旦', '2026-01-01', '2026-01-03'),
      ...workday('元旦', '2026-01-04'),
      ...holiday('春节', '2026-02-15', '2026-02-23'),
      ...workday('春节', '2026-02-14', '2026-02-28'),
      ...holiday('清明节', '2026-04-04', '2026-04-06'),
      ...holiday('劳动节', '2026-05-01', '2026-05-05'),
      ...workday('劳动节', '2026-05-09'),
      ...holiday('端午节', '2026-06-19', '2026-06-21'),
      ...holiday('中秋节', '2026-09-25', '2026-09-27'),
      ...holiday('国庆节', '2026-10-01', '2026-10-07'),
      ...workday('国庆节', '2026-09-20', '2026-10-10'),
    ],
  },
];

export function getOfficialHolidayPayload() {
  const years: OfficialHolidaySource[] = OFFICIAL_HOLIDAY_YEARS.map(({ days: _days, ...source }) => source);
  return {
    years,
    days: OFFICIAL_HOLIDAY_YEARS.flatMap((year) => year.days).sort((left, right) => left.date.localeCompare(right.date)),
  };
}
