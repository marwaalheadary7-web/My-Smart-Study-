export type Subject = {
  id: string;
  name: string;
  color: string;
  topics: Topic[];
};

export type Topic = {
  id: string;
  title: string;
  completed: boolean;
  fileSummary?: string;
};

export type Session = {
  id: string;
  subjectId: string;
  day: string; // 'Monday', 'Tuesday', etc.
  startTime: string; // '09:00'
  endTime: string; // '10:30'
};

export type TopicInsight = {
  summary: string;
  keyPoints: string[];
  recommendedVideoSearch: string;
};

export type AppNotification = {
  id: string;
  title: string;
  message: string;
  time: string;
  read: boolean;
  type: 'reminder' | 'achievement' | 'system';
};

export type StudyPlanRequest = {
  subjects: string[];
  daysPerWeek: number;
  hoursPerDay: number;
};
