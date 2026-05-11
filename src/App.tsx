/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, ChangeEvent } from 'react';
import { 
  LayoutDashboard, 
  BookOpen, 
  Calendar, 
  Sparkles, 
  Plus, 
  CheckCircle2, 
  Clock, 
  ChevronLeft,
  ChevronRight,
  Settings,
  Bell,
  Trash2,
  Brain,
  Zap,
  Youtube,
  X,
  LogIn,
  LogOut,
  User as UserIcon,
  Loader2,
  Moon,
  Sun,
  Smartphone,
  FileText
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  format, 
  startOfMonth, 
  endOfMonth, 
  startOfWeek, 
  endOfWeek, 
  eachDayOfInterval, 
  isSameMonth, 
  isSameDay, 
  addMonths, 
  subMonths,
  getDay
} from 'date-fns';
import { ar } from 'date-fns/locale';
import { Subject, Session, Topic, TopicInsight, AppNotification } from './types';
import { generateStudyPlan, getTopicInsights, extractTopicsFromFile } from './services/geminiService';
import { 
  auth, 
  db, 
  signInWithGoogle, 
  loginWithEmail,
  registerWithEmail,
  logout, 
  handleFirestoreError, 
  OperationType 
} from './services/firebase';
import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  updateDoc,
  writeBatch,
  addDoc
} from 'firebase/firestore';
import { User } from 'firebase/auth';

const DAYS = [
  { key: 'Sunday', label: 'الأحد', index: 0 },
  { key: 'Monday', label: 'الاثنين', index: 1 },
  { key: 'Tuesday', label: 'الثلاثاء', index: 2 },
  { key: 'Wednesday', label: 'الأربعاء', index: 3 },
  { key: 'Thursday', label: 'الخميس', index: 4 },
  { key: 'Friday', label: 'الجمعة', index: 5 },
  { key: 'Saturday', label: 'السبت', index: 6 },
];

const COLORS = [
  'bg-blue-500', 'bg-purple-500', 'bg-rose-500', 
  'bg-amber-500', 'bg-emerald-500', 'bg-indigo-500'
];

const GET_COLOR_RGB = (colorClass: string) => {
  switch(colorClass) {
    case 'bg-blue-500': return '59, 130, 246';
    case 'bg-purple-500': return '168, 85, 247';
    case 'bg-rose-500': return '244, 63, 94';
    case 'bg-amber-500': return '245, 158, 11';
    case 'bg-emerald-500': return '16, 185, 129';
    case 'bg-indigo-500': return '99, 102, 241';
    default: return '59, 130, 246';
  }
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'subjects' | 'schedule' | 'planner' | 'notifications'>('dashboard');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [planDays, setPlanDays] = useState(5);
  const [planHours, setPlanHours] = useState(6);
  const [newSubName, setNewSubName] = useState('');
  const [newTopicName, setNewTopicName] = useState<{ [key: string]: string }>({});
  const [selectedTopicInsight, setSelectedTopicInsight] = useState<{
    topic: Topic;
    insight: TopicInsight;
  } | null>(null);
  const [selectedQuickSummary, setSelectedQuickSummary] = useState<{
    title: string;
    summary: string;
  } | null>(null);
  const [isFetchingInsight, setIsFetchingInsight] = useState(false);
  const [selectedAddColor, setSelectedAddColor] = useState(COLORS[0]);
  const [isExtracting, setIsExtracting] = useState<string | null>(null);
  const [currentSubjectForUpload, setCurrentSubjectForUpload] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<{ file: File, subjectId: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    return localStorage.getItem('study-theme') === 'dark';
  });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>('default');

  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [showAddSession, setShowAddSession] = useState(false);
  const [newSession, setNewSession] = useState({ subjectId: '', startTime: '09:00', endTime: '10:00' });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('study-theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('study-theme', 'light');
    }
  }, [isDarkMode]);

  useEffect(() => {
    if ('Notification' in window) {
      setNotificationPermission(Notification.permission);
    }
  }, []);

  // Check for upcoming sessions and trigger notifications
  useEffect(() => {
    if (notificationPermission !== 'granted' || !user || sessions.length === 0) return;

    const interval = setInterval(() => {
      const now = new Date();
      const currentDay = DAYS[getDay(now)].key;
      const currentTimeStr = format(now, 'HH:mm');

      sessions.forEach(session => {
        if (session.day === currentDay && session.startTime === currentTimeStr) {
          const subject = subjects.find(s => s.id === session.subjectId);
          new Notification('موعد المذاكرة! 📚', {
            body: `حان الآن موعد مذاكرة مادة ${subject?.name || 'جديدة'}`,
            icon: 'https://cdn-icons-png.flaticon.com/512/3429/3429149.png'
          });
        }
      });
    }, 60000); // Check every minute

    return () => clearInterval(interval);
  }, [notificationPermission, sessions, subjects, user]);

  // --- Auth & Firestore Sync ---
  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((u) => {
      setUser(u);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) {
      setSubjects([]);
      setSessions([]);
      setNotifications([]);
      return;
    }

    const subsRef = collection(db, `users/${user.uid}/subjects`);
    const unsubSubs = onSnapshot(subsRef, (snapshot) => {
      setSubjects(snapshot.docs.map(d => d.data() as Subject));
    }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/subjects`));

    const sessionsRef = collection(db, `users/${user.uid}/sessions`);
    const unsubSessions = onSnapshot(sessionsRef, (snapshot) => {
      setSessions(snapshot.docs.map(d => d.data() as Session));
    }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/sessions`));

    const notifsRef = collection(db, `users/${user.uid}/notifications`);
    const unsubNotifs = onSnapshot(notifsRef, (snapshot) => {
      setNotifications(snapshot.docs.map(d => d.data() as AppNotification));
    }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/notifications`));

    return () => {
      unsubSubs();
      unsubSessions();
      unsubNotifs();
    };
  }, [user]);

  // --- Notification Checker ---
  useEffect(() => {
    const checkSessions = () => {
      const now = new Date();
      const currentDay = now.toLocaleDateString('en-US', { weekday: 'long' });
      const currentTime = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');

      sessions.forEach(session => {
        if (session.day === currentDay && session.startTime === currentTime) {
          const subject = subjects.find(s => s.id === session.subjectId);
          const notificationId = `session-${session.id}-${currentTime}`;
          
          // Only add if not already notified for this exact time
          if (!notifications.some(n => n.id === notificationId)) {
            const newNotif: AppNotification = {
              id: notificationId,
              title: 'حان وقت المذاكرة! 📚',
              message: `بدأت الآن جلسة مادة: ${subject?.name || 'مادة غير معروفة'}`,
              time: currentTime,
              read: false,
              type: 'reminder'
            };
            setNotifications(prev => [newNotif, ...prev]);
          }
        }
      });
    };

    const interval = setInterval(checkSessions, 30000); // Check every 30 seconds
    return () => clearInterval(interval);
  }, [sessions, subjects, notifications]);

  // Auth states (Moved here to maintain stable hook indices 1-25)
  const [isRegistering, setIsRegistering] = useState(false);
  const [formData, setFormData] = useState({ email: '', password: '', name: '' });
  const [authError, setAuthError] = useState('');
  const [isAuthPending, setIsAuthPending] = useState(false);

  // --- Memoized Stats ---
  const stats = useMemo(() => {
    const totalTopics = subjects.reduce((acc, s) => acc + (s.topics?.length || 0), 0);
    const completedTopics = subjects.reduce((acc, s) => acc + (s.topics?.filter(t => t.completed).length || 0), 0);
    const progress = totalTopics > 0 ? Math.round((completedTopics / totalTopics) * 100) : 0;
    
    const todayDay = DAYS[getDay(new Date())].key;
    const todaySessions = sessions.filter(s => s.day === todayDay).slice(0, 4);

    return { totalTopics, completedTopics, progress, todaySessions };
  }, [subjects, sessions]);

  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);
    return eachDayOfInterval({ start: startDate, end: endDate });
  }, [currentMonth]);

  // --- Actions ---
  const deleteDocSafely = async (path: string, op: OperationType) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, path));
    } catch (err) {
      handleFirestoreError(err, op, path);
    }
  };

  const clearAllNotifications = async () => {
    if (!user || notifications.length === 0) return;
    try {
      const batch = writeBatch(db);
      notifications.forEach(n => {
        batch.delete(doc(db, `users/${user.uid}/notifications`, n.id));
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/notifications`);
    }
  };

  const clearAllSessions = async () => {
    if (!user || sessions.length === 0) return;
    if (!window.confirm('هل أنت متأكد من حذف جميع جلسات المذاكرة؟')) return;
    try {
      const batch = writeBatch(db);
      sessions.forEach(s => {
        batch.delete(doc(db, `users/${user.uid}/sessions`, s.id));
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/sessions`);
    }
  };

  const addSubject = async (name: string, color?: string) => {
    if (!name.trim() || !user) return;
    const sId = crypto.randomUUID();
    const newSubject: Subject = {
      id: sId,
      name,
      color: color || selectedAddColor,
      topics: []
    };
    try {
      await setDoc(doc(db, `users/${user.uid}/subjects`, sId), newSubject);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/subjects/${sId}`);
    }
  };

  const updateSubjectColor = async (subjectId: string, color: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, `users/${user.uid}/subjects`, subjectId), { color });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/subjects/${subjectId}`);
    }
  };

  const deleteSubject = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/subjects`, id));
      // cleanup sessions? (Manual in rules/client)
      const sessionsToDelete = sessions.filter(s => s.subjectId === id);
      for (const s of sessionsToDelete) {
        await deleteDoc(doc(db, `users/${user.uid}/sessions`, s.id));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/subjects/${id}`);
    }
  };

  const markNotificationRead = async (id: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, `users/${user.uid}/notifications`, id), { read: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/notifications/${id}`);
    }
  };

  const deleteNotification = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/notifications`, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/notifications/${id}`);
    }
  };

  const addTopic = async (subjectId: string, title: string) => {
    if (!user) return;
    const subject = subjects.find(s => s.id === subjectId);
    if (!subject) return;

    const updatedTopics = [...subject.topics, { id: crypto.randomUUID(), title, completed: false }];
    try {
      await updateDoc(doc(db, `users/${user.uid}/subjects`, subjectId), { topics: updatedTopics });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/subjects/${subjectId}`);
    }
  };

  const toggleTopic = async (subjectId: string, topicId: string) => {
    if (!user) return;
    const subject = subjects.find(s => s.id === subjectId);
    if (!subject) return;

    const updatedTopics = subject.topics.map(t => t.id === topicId ? { ...t, completed: !t.completed } : t);
    try {
      await updateDoc(doc(db, `users/${user.uid}/subjects`, subjectId), { topics: updatedTopics });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/subjects/${subjectId}`);
    }
  };

  const deleteTopic = async (subjectId: string, topicId: string) => {
    if (!user) return;
    const subject = subjects.find(s => s.id === subjectId);
    if (!subject) return;

    const updatedTopics = subject.topics.filter(t => t.id !== topicId);
    try {
      await updateDoc(doc(db, `users/${user.uid}/subjects`, subjectId), { topics: updatedTopics });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/subjects/${subjectId}`);
    }
  };

  const handleGeneratePlan = async () => {
    if (subjects.length === 0 || !user) return;
    setIsGenerating(true);
    const subjectNames = subjects.map(s => s.name);
    const newSessions = await generateStudyPlan(subjectNames, planDays, planHours);
    
    // Map AI generated sessions and save to Firestore
    try {
      const batch = writeBatch(db);
      for (const s of newSessions) {
        const parentSubject = subjects.find(sub => sub.name === s.subjectId) || subjects[0];
        const sId = crypto.randomUUID();
        const mappedSession: Session = { ...s, subjectId: parentSubject.id, id: sId };
        const sessionDocRef = doc(db, `users/${user.uid}/sessions`, sId);
        batch.set(sessionDocRef, mappedSession);
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/sessions`);
    }

    setIsGenerating(false);
    setActiveTab('schedule');
  };

  const addStudySession = async () => {
    if (!user || !newSession.subjectId) return;
    const sId = crypto.randomUUID();
    const dayKey = DAYS[getDay(selectedDate)].key;
    const sessionData: Session = {
      id: sId,
      subjectId: newSession.subjectId,
      day: dayKey,
      startTime: newSession.startTime,
      endTime: newSession.endTime
    };
    
    try {
      await setDoc(doc(db, `users/${user.uid}/sessions`, sId), sessionData);
      setShowAddSession(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/sessions/${sId}`);
    }
  };

  const deleteStudySession = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/sessions`, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/sessions/${id}`);
    }
  };

  const handleFetchInsight = async (subject: Subject, topic: Topic) => {
    setIsFetchingInsight(true);
    const insight = await getTopicInsights(topic.title, subject.name, topic.fileSummary);
    if (insight) {
      setSelectedTopicInsight({ topic, insight });
    }
    setIsFetchingInsight(false);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !currentSubjectForUpload) return;
    setPendingFile({ file, subjectId: currentSubjectForUpload });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executeFileExtraction = async () => {
    if (!pendingFile || !user || isExtracting) return;
    
    const { file, subjectId } = pendingFile;
    setIsExtracting(subjectId);
    
    const readFileAsBase64 = (f: File): Promise<string> => {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const base64 = (reader.result as string).split(',')[1];
          resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
    };

    try {
      const base64 = await readFileAsBase64(file);
      const topics = await extractTopicsFromFile(base64, file.type);
      
      if (topics && topics.length > 0) {
        const subject = subjects.find(s => s.id === subjectId);
        if (subject) {
          const newTopics = topics
            .filter(t => t && t.title)
            .map(t => ({
              id: crypto.randomUUID(),
              title: t.title,
              completed: false,
              fileSummary: t.summary || ''
            }));
          const updatedTopics = [...subject.topics, ...newTopics];
          
          try {
            await updateDoc(doc(db, `users/${user.uid}/subjects`, subjectId), {
              topics: updatedTopics
            });
            
            const notifId = crypto.randomUUID();
            await setDoc(doc(db, `users/${user.uid}/notifications`, notifId), {
              id: notifId,
              title: 'تم استخراج المواضيع! ✨',
              message: `تم استخراج ${topics.length} مواضيع جديدة لمادة ${subject.name}`,
              time: format(new Date(), 'HH:mm'),
              read: false,
              type: 'system'
            });
          } catch (fireErr) {
            handleFirestoreError(fireErr, OperationType.WRITE, `users/${user.uid}/subjects/${subjectId}`);
          }
        }
      } else {
        // No topics found or empty response
        const notifId = crypto.randomUUID();
        try {
          await setDoc(doc(db, `users/${user.uid}/notifications`, notifId), {
            id: notifId,
            title: 'لم يتم العثور على مواضيع ⚠️',
            message: 'لم نتمكن من العثور على مواضيع واضحة في الملف المرفق. تأكد من أن الملف نصي وقابل للقراءة.',
            time: format(new Date(), 'HH:mm'),
            read: false,
            type: 'system'
          });
        } catch (fireErr) {
          handleFirestoreError(fireErr, OperationType.CREATE, `users/${user.uid}/notifications/${notifId}`);
        }
      }
    } catch (err) {
      console.error("File extraction error:", err);
      const notifId = crypto.randomUUID();
      try {
        await setDoc(doc(db, `users/${user.uid}/notifications`, notifId), {
          id: notifId,
          title: 'خطأ في معالجة الملف ❌',
          message: 'حدث خطأ أثناء قراءة أو تحليل الملف. يرجى المحاولة مرة أخرى بملف صالح.',
          time: format(new Date(), 'HH:mm'),
          read: false,
          type: 'system'
        });
      } catch (fireErr) {
        handleFirestoreError(fireErr, OperationType.CREATE, `users/${user.uid}/notifications/${notifId}`);
      }
    } finally {
      setIsExtracting(null);
      setCurrentSubjectForUpload(null);
      setPendingFile(null);
    }
  };

  // --- Renderers ---
  const renderDashboard = () => {
    return (
      <div className="space-y-8 lg:space-y-12">
        <header className="flex flex-col gap-2">
          <h1 className="text-4xl lg:text-5xl font-bold text-slate-900 dark:text-white tracking-tight">أهلاً بك، {user?.displayName?.split(' ')[0] || 'طالبنا'} 👋</h1>
          <p className="text-slate-500 dark:text-slate-400 font-medium tracking-tight">لديك {stats.todaySessions.length} جلسات دراسية تنتظرك اليوم.</p>
        </header>

        {/* Bento Grid layout */}
        <div className="bento-grid">
          {/* Progress Card */}
          <div className="bento-wide glass-card p-10 rounded-[3rem] relative overflow-hidden flex flex-col justify-center">
            <div className="absolute top-[-20%] right-[-10%] w-[40%] h-[120%] bg-indigo-500/10 dark:bg-indigo-500/5 blur-[60px] rounded-full pointer-events-none" />
            
            <div className="relative z-10">
              <p className="text-indigo-600 dark:text-indigo-400 text-xs font-black uppercase tracking-widest mb-4">التقدم الإجمالي</p>
              <div className="flex items-end gap-2 mb-8">
                <h3 className="text-7xl font-black text-slate-900 dark:text-white leading-none">{stats.progress}%</h3>
                <Sparkles className="text-amber-500 mb-2 animate-float" size={28} />
              </div>
              
              <div className="space-y-4">
                <div className="flex justify-between items-center text-sm font-bold text-slate-600 dark:text-slate-400 px-1">
                  <span>{stats.completedTopics} من {stats.totalTopics} مواضيع مكتملة</span>
                </div>
                <div className="h-4 bg-slate-100 dark:bg-white/5 rounded-full overflow-hidden p-1 border border-slate-200 dark:border-white/5 shadow-inner">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${stats.progress}%` }}
                    transition={{ duration: 1.2, ease: "circOut" }}
                    className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full shadow-[0_0_20px_rgba(99,102,241,0.4)]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* AI Banner */}
          <div className="glass-card p-10 rounded-[3rem] bg-indigo-600 text-white flex flex-col justify-between shadow-2xl shadow-indigo-600/25 border-none bento-high relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:opacity-20 transition-opacity">
                <Sparkles className="w-32 h-32" />
            </div>
            
            <div className="relative z-10">
              <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center mb-8 backdrop-blur-md ring-1 ring-white/30">
                <Brain className="w-7 h-7" />
              </div>
              <h3 className="text-2xl font-bold mb-4 leading-tight">مساعدك الذكي مستعد!</h3>
              <p className="text-indigo-100/70 text-sm leading-relaxed mb-6">دع الذكاء الاصطناعي ينظم وقتك، واكتشف نصائح مخصصة لكل موضوع دراسي.</p>
            </div>
            
            <button 
              onClick={() => setActiveTab('planner')}
              className="relative z-10 bg-white text-indigo-600 font-bold py-4 rounded-2xl shadow-lg transition-all hover:scale-105 active:scale-95 shadow-indigo-950/20"
            >
              اطلب خطة ذكية
            </button>
          </div>

          {/* Today's Sessions */}
          <div className="bento-wide space-y-6">
            <div className="flex items-center justify-between px-2">
              <h2 className="text-2xl font-bold text-slate-800 dark:text-slate-200">جلسات اليوم</h2>
              <button 
                onClick={() => setActiveTab('schedule')}
                className="text-indigo-600 dark:text-indigo-400 text-sm font-bold flex items-center gap-1 hover:underline"
              >
                الجدول الكامل <ChevronLeft size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {stats.todaySessions.length === 0 ? (
                <div className="col-span-full glass-card p-12 rounded-[2.5rem] border-dashed border-slate-200 dark:border-white/10 flex flex-col items-center justify-center text-slate-400 min-h-[200px]">
                  <Clock className="mb-4 opacity-10" size={40} />
                  <p className="font-medium text-sm">لا توجد جلسات مجدولة مسبقاً لهذا اليوم.</p>
                </div>
              ) : (
                stats.todaySessions.map((session, idx) => {
                  const subject = subjects.find(s => s.id === session.subjectId);
                  return (
                    <motion.div 
                      key={session.id}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: idx * 0.1 }}
                      className="glass-card p-6 rounded-[2.25rem] flex items-center justify-between group hover:shadow-xl hover:shadow-indigo-500/10 cursor-pointer"
                      onClick={() => setActiveTab('schedule')}
                    >
                      <div className="flex items-center gap-5">
                        <div className={`w-3 h-12 rounded-full ${subject?.color || 'bg-slate-300'}`} />
                        <div>
                          <h4 className="font-bold text-lg text-slate-900 dark:text-white leading-tight mb-1">{subject?.name || 'مادة جديدة'}</h4>
                          <div className="flex items-center gap-2 text-[10px] uppercase font-black text-slate-400 tracking-wider">
                            <Clock size={12} className="text-indigo-500" />
                            {session.startTime} - {session.endTime}
                          </div>
                        </div>
                      </div>
                      <div className="w-11 h-11 rounded-xl bg-slate-50 dark:bg-white/5 flex items-center justify-center text-slate-200 dark:text-slate-700 group-hover:text-emerald-500 transition-all duration-300">
                        <CheckCircle2 size={24} />
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderSubjects = () => {
    return (
      <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1">
            <h1 className="text-4xl font-bold text-slate-900 dark:text-white tracking-tight">المواد الدراسية</h1>
            <p className="text-slate-500 dark:text-slate-400 font-medium">نظم مواضيعك، استخرجها من ملفاتك، وتابع إنجازك.</p>
          </div>
          
          <div className="flex flex-col gap-3 glass-card p-4 rounded-[2rem] shadow-sm">
            <div className="flex gap-2">
              <input 
                type="text" 
                placeholder="أضف مادة جديدة..."
                className="bg-white dark:bg-slate-800 border-none rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none w-full md:w-64 dark:text-white shadow-inner"
                value={newSubName}
                onChange={e => setNewSubName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && (addSubject(newSubName), setNewSubName(''))}
              />
              <button 
                type="button"
                onClick={() => { addSubject(newSubName); setNewSubName(''); }}
                className={`${selectedAddColor} text-white p-2.5 rounded-xl shadow-lg transition-all hover:scale-110 active:scale-95`}
              >
                <Plus size={20} />
              </button>
            </div>
            <div className="flex gap-2 justify-center px-2">
                {COLORS.map(color => (
                    <button 
                      type="button"
                      key={color}
                      onClick={() => setSelectedAddColor(color)}
                      className={`w-5 h-5 rounded-full border-2 transition-transform ${color} ${selectedAddColor === color ? 'border-slate-900 dark:border-white scale-125' : 'border-transparent opacity-60'}`}
                    />
                ))}
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {subjects.map(subject => {
            const completedCount = subject.topics.filter(t => t.completed).length;
            const progressPercent = subject.topics.length > 0 ? Math.round((completedCount / subject.topics.length) * 100) : 0;
            
            return (
              <motion.div 
                key={subject.id} 
                layout
                className="glass-card rounded-[3rem] overflow-hidden flex flex-col group hover:shadow-2xl hover:shadow-slate-200/50 dark:hover:shadow-none transition-all duration-500"
              >
                <div className={`p-6 ${subject.color} text-white flex items-center justify-between`}>
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-white/20 rounded-xl">
                        <BookOpen size={20} />
                    </div>
                    <div>
                        <h3 className="font-bold text-lg leading-tight">{subject.name}</h3>
                        <p className="text-[10px] uppercase font-black tracking-widest opacity-80">{subject.topics.length} مواضيع</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button 
                      onClick={() => {
                        setCurrentSubjectForUpload(subject.id);
                        fileInputRef.current?.click();
                      }}
                      disabled={isExtracting !== null}
                      className="p-2 bg-white/10 hover:bg-white/20 rounded-xl transition-all disabled:opacity-50 group/ai"
                      title="استخراج من ملف"
                    >
                      {isExtracting === subject.id ? (
                        <Loader2 className="w-5 h-5 animate-spin" />
                      ) : (
                        <Sparkles size={20} className="group-hover/ai:rotate-12 transition-transform duration-300" />
                      )}
                    </button>
                    <button 
                      onClick={() => deleteSubject(subject.id)} 
                      className="p-2 bg-white/10 hover:bg-rose-500 rounded-xl transition-all text-white/90 shadow-sm"
                      title="حذف المادة"
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                </div>

                <div className="p-8 flex-1 space-y-6">
                  {/* Subject Progress */}
                  <div className="flex items-center gap-4">
                    <div className="flex-1 h-2 bg-slate-100 dark:bg-white/5 rounded-full overflow-hidden">
                        <div className={`h-full ${subject.color} transition-all duration-1000`} style={{ width: `${progressPercent}%` }} />
                    </div>
                    <span className="text-xs font-black text-slate-400">{progressPercent}%</span>
                  </div>

                  <div className="space-y-3">
                    {subject.topics.map(topic => (
                      <div key={topic.id} className="flex items-center justify-between group/topic px-4 py-3 rounded-2xl bg-slate-50/50 dark:bg-white/5 border border-transparent hover:border-indigo-100 dark:hover:border-white/10 transition-all">
                        <div className="flex items-center gap-4">
                          <button 
                            onClick={() => toggleTopic(subject.id, topic.id)}
                            className={`p-0.5 rounded-lg border-2 transition-all ${topic.completed ? 'bg-emerald-500 border-emerald-500 text-white' : 'border-slate-200 dark:border-slate-800 text-transparent hover:border-emerald-500'}`}
                          >
                            <CheckCircle2 size={16} />
                          </button>
                          <span className={`text-sm font-bold ${topic.completed ? 'line-through text-slate-400 font-medium' : 'text-slate-700 dark:text-slate-200'}`}>
                            {topic.title}
                          </span>
                        </div>
                        
                        <div className="flex items-center gap-2 opacity-0 group-hover/topic:opacity-100 transition-opacity">
                          {topic.fileSummary && (
                            <button 
                              onClick={() => setSelectedQuickSummary({ title: topic.title, summary: topic.fileSummary! })}
                              className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 flex items-center justify-center hover:scale-110 transition-transform shadow-sm"
                            >
                              <FileText size={14} />
                            </button>
                          )}
                          <button 
                            onClick={() => handleFetchInsight(subject, topic)}
                            disabled={isFetchingInsight}
                            className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 flex items-center justify-center hover:scale-110 hover:bg-indigo-600 hover:text-white transition-all shadow-sm group/zap"
                            title="تحليل ذكي"
                          >
                            <Zap size={14} className="group-hover/zap:animate-pulse" />
                          </button>
                          <button 
                            onClick={() => deleteTopic(subject.id, topic.id)}
                            className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-500/10 text-rose-600 flex items-center justify-center hover:scale-110 hover:bg-rose-600 hover:text-white transition-all shadow-sm"
                            title="حذف الموضوع"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-2">
                    <input 
                      type="text" 
                      placeholder="أضف موضوعاً..."
                      className="flex-1 bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl px-4 py-2 text-xs font-bold outline-none focus:ring-2 focus:ring-indigo-500/30 transition-all dark:text-white"
                      value={newTopicName[subject.id] || ''}
                      onChange={e => setNewTopicName({ ...newTopicName, [subject.id]: e.target.value })}
                      onKeyDown={e => e.key === 'Enter' && (addTopic(subject.id, newTopicName[subject.id]), setNewTopicName({ ...newTopicName, [subject.id]: '' }))}
                    />
                    <button 
                      onClick={() => { addTopic(subject.id, newTopicName[subject.id]); setNewTopicName({ ...newTopicName, [subject.id]: '' }); }}
                      className="bg-slate-900 dark:bg-indigo-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:scale-105 transition-all shadow-lg shadow-slate-900/10"
                    >
                      إضافة
                    </button>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSchedule = () => {
    const selectedDayKey = DAYS[getDay(selectedDate)].key;
    const selectedDaySessions = sessions
      .filter(s => s.day === selectedDayKey)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    return (
      <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <header className="flex items-center justify-between">
          <div className="space-y-1">
            <h1 className="text-4xl font-bold text-slate-900 dark:text-white tracking-tight">الجدول الدراسي</h1>
            <p className="text-slate-500 dark:text-slate-400 font-medium tracking-tight">حدد موعداً لمذاكرتك وتابع تقدمك اليومي.</p>
          </div>
            <button 
              onClick={async () => {
                if (!user) return;
                if (confirm('هل أنت متأكد من مسح الجدول بالكامل؟')) {
                  try {
                    const batch = writeBatch(db);
                    sessions.forEach(s => batch.delete(doc(db, `users/${user.uid}/sessions`, s.id)));
                    await batch.commit();
                  } catch (err) {
                    handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/sessions`);
                  }
                }
              }}
              className="text-rose-600 dark:text-rose-400 text-sm font-black bg-rose-50 dark:bg-rose-500/10 px-5 py-3 rounded-2xl hover:bg-rose-600 hover:text-white transition-all shadow-sm flex items-center gap-2 group"
            >
              <Trash2 size={16} className="group-hover:scale-110 transition-transform" />
              مسح الجدول
            </button>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          {/* Calendar Side */}
          <div className="lg:col-span-2 space-y-6">
            <div className="glass-card p-10 rounded-[3rem] shadow-slate-200/50 dark:shadow-none border-none">
              <div className="flex items-center justify-between mb-10">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {format(currentMonth, 'MMMM yyyy', { locale: ar })}
                </h2>
                <div className="flex gap-3">
                  <button 
                    type="button"
                    onClick={() => setCurrentMonth(subMonths(currentMonth, 1))} 
                    className="p-4 glass-card rounded-2xl hover:bg-white dark:hover:bg-white/5 transition-all active:scale-95 shadow-sm"
                  >
                    <ChevronRight size={20} />
                  </button>
                  <button 
                    type="button"
                    onClick={() => setCurrentMonth(addMonths(currentMonth, 1))} 
                    className="p-4 glass-card rounded-2xl hover:bg-white dark:hover:bg-white/5 transition-all active:scale-95 shadow-sm"
                  >
                    <ChevronLeft size={20} />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 mb-6">
                {['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].map(d => (
                  <div key={d} className="text-center text-[10px] font-black text-slate-400 uppercase tracking-widest py-2">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-3">
                {calendarDays.map((day, i) => {
                  const dayKey = DAYS[getDay(day)].key;
                  const hasSessions = sessions.some(s => s.day === dayKey);
                  const isToday = isSameDay(day, new Date());
                  const isSelected = isSameDay(day, selectedDate);
                  const isCurrentMonth = isSameMonth(day, currentMonth);

                  return (
                    <button
                      key={i}
                      onClick={() => setSelectedDate(day)}
                      className={`
                        aspect-square relative flex flex-col items-center justify-center rounded-2xl transition-all border-none
                        ${!isCurrentMonth ? 'opacity-20' : 'opacity-100'}
                        ${isSelected ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-500/30 scale-110 z-10' : 'bg-slate-50/50 dark:bg-white/5 hover:bg-indigo-50 dark:hover:bg-white/10'}
                        ${isToday && !isSelected ? 'ring-2 ring-indigo-500 ring-offset-4 dark:ring-offset-slate-900 ring-offset-transparent font-bold' : ''}
                      `}
                    >
                      <span className="text-sm font-bold">{format(day, 'd')}</span>
                      {hasSessions && (
                        <div className={`w-1.5 h-1.5 rounded-full mt-1.5 ${isSelected ? 'bg-white' : 'bg-indigo-500 animate-pulse'}`} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Day Details Side */}
          <div className="space-y-6">
            <div className="glass-card p-8 rounded-[3rem] shadow-slate-200/50 dark:shadow-none border-none">
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h3 className="font-bold text-xl text-slate-900 dark:text-white">
                    {format(selectedDate, 'EEEE', { locale: ar })}
                  </h3>
                  <p className="text-sm text-slate-500 font-bold opacity-70">
                    {format(selectedDate, 'd MMMM', { locale: ar })}
                  </p>
                </div>
                <button 
                  type="button"
                  onClick={() => setShowAddSession(true)}
                  className="w-12 h-12 bg-indigo-600 text-white rounded-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all shadow-lg shadow-indigo-500/20"
                >
                  <Plus size={24} />
                </button>
              </div>

              <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                {selectedDaySessions.length === 0 ? (
                  <div className="text-center py-16 glass-card border-dashed border-slate-200 dark:border-white/5 rounded-[2.5rem] text-slate-400">
                    <Calendar className="w-12 h-12 mx-auto mb-4 opacity-10" />
                    <p className="text-sm font-medium">لا توجد جلسات لهذا اليوم.</p>
                  </div>
                ) : (
                  selectedDaySessions.map(session => {
                    const subject = subjects.find(sub => sub.id === session.subjectId);
                    return (
                      <div 
                        key={session.id} 
                        className="glass-card p-5 rounded-[2.25rem] border-none flex items-center justify-between group hover:bg-slate-50 dark:hover:bg-white/5 transition-all"
                      >
                        <div className="flex items-center gap-4">
                          <div className={`w-3 h-10 rounded-full ${subject?.color || 'bg-slate-300'}`} />
                          <div>
                            <h4 className="font-bold text-slate-900 dark:text-white leading-tight mb-1">{subject?.name || 'مادة'}</h4>
                            <div className="flex items-center gap-2 text-[10px] text-slate-400 font-black uppercase tracking-widest">
                              <Clock size={12} className="text-indigo-500" />
                              {session.startTime} - {session.endTime}
                            </div>
                          </div>
                        </div>
                    <button 
                      type="button"
                      onClick={() => deleteStudySession(session.id)}
                      className="p-3 opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-xl transition-all"
                      title="حذف الجلسة"
                    >
                      <Trash2 size={18} />
                    </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="glass-card p-8 rounded-[3rem] bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-xl shadow-indigo-500/25 border-none relative overflow-hidden group">
               <div className="absolute top-0 right-0 p-6 opacity-10 group-hover:opacity-20 transition-opacity">
                  <Zap size={80} />
               </div>
               <div className="relative z-10">
                 <h4 className="font-bold text-lg mb-2">تلميحة اليوم</h4>
                 <p className="text-sm text-indigo-100/80 leading-relaxed font-medium">أفضل وقت للمذاكرة هو الصباح الباكر عندما يكون العقل في قمة نشاطه، ابدأ بالأصعب دائماً!</p>
               </div>
            </div>
          </div>
        </div>

        {/* Add Session Modal */}
        <AnimatePresence>
          {showAddSession && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/40 backdrop-blur-md" onClick={() => setShowAddSession(false)}>
              <motion.div 
                initial={{ scale: 0.95, opacity: 0, y: 15 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.95, opacity: 0, y: 15 }}
                className="glass-card w-full max-w-md rounded-[3rem] border-none shadow-2xl p-10 space-y-8"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-3xl font-bold text-slate-900 dark:text-white tracking-tight">إضافة جلسة</h3>
                  <button 
                    type="button"
                    onClick={() => setShowAddSession(false)} 
                    className="p-3 glass-card rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-500/10 text-rose-500 transition-colors"
                  >
                    <X size={24} />
                  </button>
                </div>

                <div className="space-y-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">المادة الدراسية</label>
                    <select 
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-white/5 rounded-[1.25rem] px-6 py-4 outline-none focus:ring-4 focus:ring-indigo-500/10 dark:text-white font-bold appearance-none shadow-inner"
                      value={newSession.subjectId}
                      onChange={e => setNewSession({ ...newSession, subjectId: e.target.value })}
                    >
                      <option value="">اختر مادة...</option>
                      {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">وقت البدء</label>
                      <input 
                        type="time" 
                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-white/5 rounded-[1.25rem] px-6 py-4 outline-none focus:ring-4 focus:ring-indigo-500/10 dark:text-white font-mono shadow-inner"
                        value={newSession.startTime}
                        onChange={e => setNewSession({ ...newSession, startTime: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">وقت الانتهاء</label>
                      <input 
                        type="time" 
                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-white/5 rounded-[1.25rem] px-6 py-4 outline-none focus:ring-4 focus:ring-indigo-500/10 dark:text-white font-mono shadow-inner"
                        value={newSession.endTime}
                        onChange={e => setNewSession({ ...newSession, endTime: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <button 
                  type="button"
                  onClick={addStudySession}
                  disabled={!newSession.subjectId}
                  className="w-full py-5 bg-indigo-600 text-white rounded-[1.5rem] font-bold hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-500/20 disabled:opacity-50 active:scale-95"
                >
                  تأكيد الحفظ
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const renderAIPlanner = () => (
    <div className="max-w-2xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="text-center space-y-4">
        <div className="w-20 h-20 bg-blue-600 rounded-3xl flex items-center justify-center mx-auto shadow-xl shadow-blue-200/20 animate-float">
          <Sparkles className="w-10 h-10 text-white" />
        </div>
        <div className="flex flex-col items-center gap-2">
          <h1 className="text-4xl font-bold text-slate-900 dark:text-white">المخطط الذكي</h1>
          <span className="px-3 py-1 bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 text-xs font-black rounded-full border border-rose-200 dark:border-rose-800 tracking-widest uppercase">
            Japanese Methodology • الفلسفة اليابانية
          </span>
        </div>
        <div className="flex items-center justify-center gap-4">
          <p className="text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            توليد جدول دراسي بنظام "كايزن" الياباني للتركيز العميق، الانضباط الصباحي، والمراجعة المستمرة.
          </p>
          <button 
            type="button"
            onClick={clearAllSessions}
            disabled={sessions.length === 0}
            className="text-rose-600 dark:text-rose-400 text-xs font-black hover:bg-rose-50 dark:hover:bg-rose-500/10 px-4 py-2 rounded-xl transition-all disabled:opacity-50 flex items-center gap-2"
          >
            <Trash2 size={14} />
            مسح الجدول الحالي
          </button>
        </div>
      </div>

      <div className="glass-bubble p-8 rounded-[2.5rem] border border-slate-100 dark:border-slate-700 shadow-sm space-y-6 transition-colors">
        <div className="space-y-4">
          <label className="text-sm font-bold text-slate-700 dark:text-slate-300">المواد المشمولة في الجدول</label>
          <div className="flex flex-wrap gap-2">
            {subjects.map(s => (
              <span key={s.id} className={`px-3 py-1 rounded-full text-xs font-bold text-white shadow-sm ${s.color}`}>
                {s.name}
              </span>
            ))}
            {subjects.length === 0 && <p className="text-rose-500 text-xs font-medium">يرجى إضافة بعض المواد أولاً.</p>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-bold text-slate-700 dark:text-slate-300">أيام الدراسة في الأسبوع</label>
            <select 
              value={planDays}
              onChange={(e) => setPlanDays(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-[1.25rem] px-4 py-3 outline-none focus:ring-2 focus:ring-blue-500 dark:text-white transition-all"
            >
              <option value={5}>5 أيام</option>
              <option value={6}>6 أيام</option>
              <option value={7}>7 أيام</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-sm font-bold text-slate-700 dark:text-slate-300">ساعات المذاكرة يومياً</label>
            <select 
              value={planHours}
              onChange={(e) => setPlanHours(Number(e.target.value))}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-[1.25rem] px-4 py-3 outline-none focus:ring-2 focus:ring-blue-500 dark:text-white transition-all"
            >
              <option value={4}>4 ساعات</option>
              <option value={6}>6 ساعات</option>
              <option value={8}>8 ساعات</option>
              <option value={10}>10 ساعات</option>
            </select>
          </div>
        </div>

        <button 
          onClick={handleGeneratePlan}
          disabled={isGenerating || subjects.length === 0}
          className="w-full py-5 bg-indigo-600 text-white rounded-[1.75rem] font-black text-xl hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3 shadow-2xl shadow-indigo-600/20 transition-all active:scale-95 group"
        >
          {isGenerating ? (
            <>
              <Loader2 className="w-6 h-6 animate-spin" />
              جاري تصميم الخطة...
            </>
          ) : (
            <>
              <Sparkles className="w-7 h-7 group-hover:rotate-12 transition-transform duration-500" />
              توليد الجدول بنظام كايزن
            </>
          )}
        </button>
      </div>

      <div className="p-6 glass-bubble bg-rose-50/50 dark:bg-rose-900/10 rounded-[2rem] border border-rose-100 dark:border-rose-900/30 flex gap-4 transition-colors">
        <Brain className="w-6 h-6 text-rose-600 dark:text-rose-500 flex-shrink-0" />
        <p className="text-sm text-rose-800 dark:text-rose-200/70">
          نظامنا يعتمد الآن على <strong>قاعدة 50/10</strong> اليابانية: 50 دقيقة تركيز تام تليها 10 دقائق راحة ذهنية. هذا يضمن أعلى مستويات الاستيعاب دون إجهاد.
        </p>
      </div>
    </div>
  );

  const renderNotifications = () => {
    const handleRequestPermission = async () => {
      if (!('Notification' in window)) return;
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
    };

    return (
      <div className="max-w-2xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
        <header className="flex items-center justify-between">
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">التنبيهات</h1>
          <div className="flex gap-4">
            <button 
              type="button"
              onClick={async () => {
                if (!user) return;
                try {
                  const batch = writeBatch(db);
                  notifications.filter(n => !n.read).forEach(n => batch.update(doc(db, `users/${user.uid}/notifications`, n.id), { read: true }));
                  await batch.commit();
                } catch (err) {
                  handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/notifications`);
                }
              }}
              className="text-blue-600 dark:text-blue-400 text-sm font-bold hover:underline disabled:opacity-50"
              disabled={!notifications.some(n => !n.read)}
            >
              تحديد الكل كمقروء
            </button>
            <button 
              type="button"
              onClick={clearAllNotifications}
              className="px-4 py-2 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-black rounded-xl hover:bg-rose-600 hover:text-white transition-all disabled:opacity-50 flex items-center gap-2"
              disabled={notifications.length === 0}
            >
              <Trash2 size={14} />
              حذف الكل
            </button>
          </div>
        </header>

        {/* Reminders Setup Card */}
        <div className="glass-bubble p-8 rounded-[3rem] border border-blue-100 dark:border-blue-900/30 bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-950/20 dark:to-indigo-950/20 overflow-hidden relative group">
          <div className="absolute top-0 right-0 p-8 opacity-10 group-hover:opacity-20 transition-opacity">
            <Zap className="w-24 h-24 text-blue-600" />
          </div>
          <div className="relative z-10 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-200/20">
                <Bell className="w-5 h-5 text-white" />
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">تفعيل التذكير على الهاتف</h2>
            </div>
            <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed max-w-md">
              للحصول على تنبيهات مباشرة على شاشة قفل هاتفك، اضغط على تفعيل التنبيهات، ثم قم بإضافة التطبيق لسطح الشاشة من قائمة خيارات المتصفح.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              {notificationPermission !== 'granted' ? (
                <button 
                  onClick={handleRequestPermission}
                  className="bg-blue-600 text-white px-6 py-3 rounded-2xl font-bold hover:bg-blue-700 transition-all shadow-lg shadow-blue-200/20 flex items-center gap-2"
                >
                  <Bell className="w-5 h-5" />
                  تفعيل التنبيهات
                </button>
              ) : (
                <div className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-6 py-3 rounded-2xl font-bold flex items-center gap-2 border border-emerald-500/20">
                  <CheckCircle2 className="w-5 h-5" />
                  التنبيهات مفعلة
                </div>
              )}
              <div className="bg-white/50 dark:bg-slate-800/50 backdrop-blur px-6 py-3 rounded-2xl font-bold text-slate-600 dark:text-slate-300 text-sm flex items-center gap-2 border border-slate-200 dark:border-slate-700">
                <Smartphone className="w-5 h-5" />
                إضافة لسطح الشاشة
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {notifications.length === 0 ? (
            <div className="md:col-span-2 glass-bubble border border-slate-100 dark:border-slate-700 rounded-[2.5rem] p-12 text-center text-slate-400">
              <Bell className="w-12 h-12 mx-auto mb-4 opacity-10" />
              <p>لا توجد تنبيهات حالياً.</p>
            </div>
          ) : (
            notifications.map(notif => (
              <motion.div 
                layout
                key={notif.id} 
                className={`p-6 rounded-[2rem] border transition-all flex gap-4 glass-bubble bubble-glow ${notif.read ? 'opacity-70 border-slate-100 dark:border-slate-700' : 'border-blue-100 dark:border-blue-900/30 shadow-blue-100/10'}`}
                style={{ '--bubble-color': notif.read ? '203, 213, 225' : '59, 130, 246' } as any}
              >
                <div className={`w-12 h-12 rounded-[1.25rem] flex items-center justify-center flex-shrink-0 ${notif.read ? 'bg-slate-100 dark:bg-slate-700 text-slate-400 dark:text-slate-500' : 'bg-blue-600 text-white shadow-lg shadow-blue-200/20'}`}>
                  <Bell className="w-6 h-6" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-1">
                    <h3 className="font-bold text-slate-900 dark:text-white">{notif.title}</h3>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">{notif.time}</span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{notif.message}</p>
                  <div className="flex gap-2">
                    {!notif.read && (
                      <button 
                        onClick={() => markNotificationRead(notif.id)}
                        className="text-xs font-bold text-blue-600 dark:text-blue-400 px-3 py-1 bg-blue-100 dark:bg-blue-900/30 rounded-lg hover:bg-blue-200 dark:hover:bg-blue-900/50 transition-colors"
                      >
                        مقروء
                      </button>
                    )}
                    <button 
                      onClick={() => deleteNotification(notif.id)}
                      className="text-[10px] font-black text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors flex items-center gap-1 group/delnotif"
                    >
                      <Trash2 size={12} className="group-hover/delnotif:scale-110 transition-transform" />
                      حذف
                    </button>
                  </div>
                </div>
              </motion.div>
            ))
          )}
        </div>
      </div>
    );
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center font-sans" dir="rtl">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-12 h-12 text-blue-600 animate-spin" />
          <p className="text-slate-500 dark:text-slate-400 font-medium">جاري التحميل...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const handleAuth = async (e: any) => {
      e.preventDefault();
      setAuthError('');
      setIsAuthPending(true);
      try {
        if (isRegistering) {
          if (!formData.name) throw new Error('يرجى إدخال الاسم');
          await registerWithEmail(formData.email, formData.password, formData.name);
        } else {
          await loginWithEmail(formData.email, formData.password);
        }
      } catch (err: any) {
        let msg = 'حدث خطأ ما';
        if (err.message.includes('auth/invalid-credential')) msg = 'بيانات الدخول غير صحيحة';
        if (err.message.includes('auth/email-already-in-use')) msg = 'البريد الإلكتروني مستخدم بالفعل';
        if (err.message.includes('auth/weak-password')) msg = 'كلمة المرور ضعيفة جداً';
        setAuthError(msg);
      } finally {
        setIsAuthPending(false);
      }
    };

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6 font-sans transition-colors relative overflow-hidden" dir="rtl">
        {/* Background blobs */}
        <div className="absolute top-0 left-0 w-full h-full pointer-events-none overflow-hidden">
          <div className="absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-indigo-500/10 blur-[120px] rounded-full animate-float" />
          <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-purple-500/10 blur-[120px] rounded-full animate-float" style={{ animationDelay: '-3s' }} />
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full glass-card rounded-[3.5rem] shadow-2xl p-10 lg:p-14 text-center space-y-10 border-none relative z-10"
        >
          <div className="space-y-6">
            <div className="w-24 h-24 bg-indigo-600 rounded-[2.5rem] flex items-center justify-center mx-auto shadow-2xl shadow-indigo-500/20 animate-float">
              <BookOpen className="w-12 h-12 text-white" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-slate-900 dark:text-white tracking-tight leading-tight mb-2">
                {isRegistering ? 'انضم إلينا' : 'عُدتَ حميداً'}
              </h1>
              <p className="text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
                {isRegistering ? 'ابدأ رحلة تفوقك الدراسي اليوم' : 'سجل دخولك لمتابعة رحلة نجاحك'}
              </p>
            </div>
          </div>

          <form onSubmit={handleAuth} className="space-y-6 text-right">
            {isRegistering && (
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-400 px-3 uppercase tracking-widest">الاسم الكامل</label>
                <input 
                  type="text" 
                  required
                  placeholder="كيف نناديك؟"
                  className="w-full bg-slate-50 dark:bg-indigo-500/5 border border-slate-100 dark:border-white/5 rounded-[1.25rem] px-6 py-4 outline-none focus:ring-4 focus:ring-indigo-500/10 dark:text-white font-bold placeholder:text-slate-300 dark:placeholder:text-slate-600 shadow-inner"
                  value={formData.name}
                  onChange={e => setFormData({...formData, name: e.target.value})}
                />
              </div>
            )}
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 px-3 uppercase tracking-widest">البريد الإلكتروني</label>
              <input 
                type="email" 
                required
                placeholder="example@mail.com"
                className="w-full bg-slate-50 dark:bg-indigo-500/5 border border-slate-100 dark:border-white/5 rounded-[1.25rem] px-6 py-4 outline-none focus:ring-4 focus:ring-indigo-500/10 dark:text-white font-bold placeholder:text-slate-300 dark:placeholder:text-slate-600 shadow-inner"
                value={formData.email}
                onChange={e => setFormData({...formData, email: e.target.value})}
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 px-3 uppercase tracking-widest">كلمة المرور</label>
              <input 
                type="password" 
                required
                placeholder="••••••••"
                className="w-full bg-slate-50 dark:bg-indigo-500/5 border border-slate-100 dark:border-white/5 rounded-[1.25rem] px-6 py-4 outline-none focus:ring-4 focus:ring-indigo-500/10 dark:text-white font-bold placeholder:text-slate-300 dark:placeholder:text-slate-600 shadow-inner"
                value={formData.password}
                onChange={e => setFormData({...formData, password: e.target.value})}
              />
            </div>

            {authError && (
              <motion.p 
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                className="text-rose-500 text-xs font-bold px-3 text-center"
              >
                {authError}
              </motion.p>
            )}

            <button 
              type="submit"
              disabled={isAuthPending}
              className="w-full py-5 bg-indigo-600 text-white rounded-[1.5rem] font-bold hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-500/20 disabled:opacity-50 flex items-center justify-center gap-3 active:scale-95"
            >
              {isAuthPending ? <Loader2 className="w-6 h-6 animate-spin" /> : (isRegistering ? 'بدء الاستخدام' : 'تسجيل الدخول')}
            </button>
          </form>

          <div className="flex items-center gap-4 py-2">
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            <span className="text-[10px] font-black text-slate-300 uppercase tracking-[0.2em]">أو البدء بـ</span>
            <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
          </div>

          <button 
            type="button"
            onClick={signInWithGoogle}
            className="w-full flex items-center justify-center gap-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 py-4 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-700 transition-all font-bold text-slate-700 dark:text-slate-200 shadow-sm"
          >
            <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" alt="Google" className="w-5 h-5" />
            الدخول السريع بجوجل
          </button>

          <p className="text-sm text-slate-500">
            {isRegistering ? 'لديك حساب بالفعل؟' : 'ليس لديك حساب؟'}
            <button 
              type="button"
              onClick={() => setIsRegistering(!isRegistering)}
              className="text-blue-600 font-bold mr-2 hover:underline"
            >
              {isRegistering ? 'سجل دخولك هنا' : 'سجل حساباً جديداً'}
            </button>
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 transition-colors duration-500 flex flex-col lg:flex-row relative overflow-x-hidden" dir="rtl">
      
      {/* Top Left Dropdown Menu */}
      <div className="fixed top-6 left-6 z-[60] flex items-center gap-3">
        <div className="relative">
          <button 
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            className="w-12 h-12 glass-card rounded-2xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-all shadow-sm border-none active:scale-95 group"
          >
            <Settings size={22} className={`transition-transform duration-500 ${isMenuOpen ? 'rotate-90' : 'group-hover:rotate-12'}`} />
          </button>

          <AnimatePresence>
            {isMenuOpen && (
              <>
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-[-1]"
                  onClick={() => setIsMenuOpen(false)}
                />
                <motion.div 
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className="absolute left-0 top-full mt-4 w-72 glass-card rounded-[2.5rem] shadow-2xl p-6 space-y-6 text-right border-none"
                >
                  {/* User Section (Quick Info) */}
                  <div className="flex items-center gap-4 p-4 bg-slate-50 dark:bg-white/5 rounded-3xl">
                    {user?.photoURL ? (
                      <img src={user.photoURL} alt="" className="w-12 h-12 rounded-2xl shadow-sm" />
                    ) : (
                      <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white font-black text-xl">
                        {user?.displayName?.[0] || 'T'}
                      </div>
                    )}
                    <div className="overflow-hidden">
                      <p className="text-sm font-black text-slate-900 dark:text-white truncate">{user?.displayName}</p>
                      <p className="text-[10px] text-slate-400 truncate">{user?.email}</p>
                    </div>
                  </div>

                  {/* Tools Section */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between px-2">
                       <p className="text-[10px] items-center font-black text-slate-400 uppercase tracking-widest">أدوات التحكم</p>
                       <button 
                         onClick={() => setIsDarkMode(!isDarkMode)}
                         className="p-2 glass-card rounded-xl border-none shadow-sm text-indigo-500"
                         title={isDarkMode ? 'الوضع المضيء' : 'الوضع الليلي'}
                       >
                         {isDarkMode ? <Sun size={14} /> : <Moon size={14} />}
                       </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      <button 
                        onClick={() => { setActiveTab('schedule'); setShowAddSession(true); setIsMenuOpen(false); }}
                        className="flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-slate-50 dark:hover:bg-white/5 transition-all text-slate-600 dark:text-slate-300 font-bold text-sm"
                      >
                        <Plus size={18} className="text-indigo-500" />
                        <span>إضافة جلسة يدوية</span>
                      </button>
                      <button 
                        onClick={() => { setActiveTab('planner'); setIsMenuOpen(false); }}
                        className="flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-slate-50 dark:hover:bg-white/5 transition-all text-slate-600 dark:text-slate-300 font-bold text-sm"
                      >
                        <Sparkles size={18} className="text-amber-500" />
                        <span>المخطط الذكي</span>
                      </button>
                      <div className="h-px bg-slate-100 dark:bg-white/5 mx-2" />
                      <button 
                        onClick={() => { clearAllSessions(); setIsMenuOpen(false); }}
                        className="flex items-center gap-3 px-4 py-3 rounded-2xl hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-all text-rose-500 font-bold text-sm"
                      >
                        <Trash2 size={18} />
                        <span>مسح الجدول الدراسي</span>
                      </button>
                    </div>
                  </div>

                  {/* Actions Section */}
                  <div className="pt-4 border-t border-slate-100 dark:border-white/5">
                    <button 
                      onClick={logout}
                      className="w-full flex items-center justify-center gap-3 px-4 py-4 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-black text-sm hover:scale-[1.02] active:scale-95 transition-all shadow-lg"
                    >
                      <LogOut size={18} />
                      <span>تسجيل الخروج</span>
                    </button>
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>

        {/* Quick Add Button (Desktop visible only) */}
        <button 
          onClick={() => { setActiveTab('schedule'); setShowAddSession(true); }}
          className="hidden md:flex h-12 px-6 glass-card rounded-2xl items-center gap-3 text-indigo-600 dark:text-indigo-400 font-black text-xs hover:bg-white dark:hover:bg-slate-800 transition-all shadow-sm border-none active:scale-95 group"
          title="إضافة جلسة سريعة"
        >
          <Plus size={18} className="group-hover:rotate-90 transition-transform" />
          <span>إضافة جلسة</span>
        </button>
      </div>

      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:flex w-[280px] h-screen fixed right-0 top-0 bg-white/50 dark:bg-slate-900/50 backdrop-blur-xl border-l border-slate-100 dark:border-white/5 flex-col justify-between p-8 z-50">
        <div className="space-y-10">
          <div className="flex items-center gap-4 px-2">
            <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <BookOpen className="text-white" size={24} />
            </div>
            <span className="text-2xl font-black tracking-tight dark:text-white">دراستي</span>
          </div>

          <nav className="space-y-3">
            {[
              { id: 'dashboard', icon: LayoutDashboard, label: 'الرئيسية' },
              { id: 'subjects', icon: BookOpen, label: 'المواد الدراسية' },
              { id: 'schedule', icon: Calendar, label: 'الجدول الزمني' },
              { id: 'planner', icon: Sparkles, label: 'المخطط الذكي' },
              { id: 'notifications', icon: Bell, label: 'التنبيهات' },
            ].map(item => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id as any)}
                className={`w-full flex items-center gap-4 px-5 py-4 rounded-2xl font-bold transition-all group ${
                  activeTab === item.id 
                    ? 'bg-indigo-600 text-white shadow-xl shadow-indigo-500/25' 
                    : 'text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-white/5'
                }`}
              >
                <item.icon size={22} className={activeTab === item.id ? 'animate-pulse' : 'group-hover:scale-110 transition-transform'} />
                <span className="tracking-tight">{item.label}</span>
                {item.id === 'notifications' && notifications.some(n => !n.read) && (
                  <div className="mr-auto w-2 h-2 bg-rose-500 rounded-full shadow-[0_0_8px_rgba(244,63,94,0.6)]" />
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="space-y-6">
          <div className="p-5 glass-card rounded-[2rem] border-none flex items-center gap-4 bg-slate-50 dark:bg-white/5">
            {user.photoURL ? (
              <img src={user.photoURL} alt={user.displayName || ''} className="w-10 h-10 rounded-xl shadow-sm border border-white dark:border-white/10" />
            ) : (
                <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-500/20 flex items-center justify-center text-indigo-600">
                    <UserIcon size={20} />
                </div>
            )}
            <div className="overflow-hidden">
              <p className="text-xs font-black text-slate-900 dark:text-white truncate">{user.displayName}</p>
              <button 
                onClick={logout}
                className="text-[10px] font-black text-rose-500 flex items-center gap-1 hover:underline mt-1"
              >
                خروج <LogOut size={10} />
              </button>
            </div>
          </div>
          
          <button 
            onClick={() => setIsDarkMode(!isDarkMode)}
            className="w-full flex items-center justify-between px-6 py-4 rounded-2xl glass-card border-none hover:bg-slate-50 dark:hover:bg-white/5 transition-all text-slate-500"
          >
            <span className="text-xs font-black uppercase tracking-widest">{isDarkMode ? 'الوضع المضيء' : 'الوضع الليلي'}</span>
            {isDarkMode ? <Sun size={20} className="text-amber-500" /> : <Moon size={20} className="text-indigo-400" />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pr-[280px] pb-24 lg:pb-0">
        {/* Mobile Header */}
        <header className="lg:hidden p-6 flex items-center justify-between sticky top-0 bg-slate-50/80 dark:bg-slate-950/80 backdrop-blur-xl z-[40]">
           <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <BookOpen size={20} className="text-white" />
              </div>
              <span className="text-xl font-black text-slate-900 dark:text-white">دراستي</span>
           </div>
           {/* Mobile menu trigger is handled by the fixed component below, but we can add a placeholder or spacing here */}
           <div className="w-12 h-12" /> 
        </header>

        <main className="p-6 lg:p-14 max-w-6xl mx-auto">
          <AnimatePresence mode="wait">
            {activeTab === 'dashboard' && renderDashboard()}
            {activeTab === 'subjects' && renderSubjects()}
            {activeTab === 'schedule' && renderSchedule()}
            {activeTab === 'planner' && renderAIPlanner()}
            {activeTab === 'notifications' && renderNotifications()}
          </AnimatePresence>
        </main>
      </div>
      {/* File Extraction Confirmation Modal */}
      <AnimatePresence>
        {pendingFile && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-900/60 backdrop-blur-sm"
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.9, opacity: 0, y: 20 }}
              className="bg-white dark:bg-slate-800 w-full max-w-md rounded-3xl p-8 shadow-2xl text-right"
            >
              <div className="flex items-center gap-4 mb-6 text-blue-600 dark:text-blue-400">
                <FileText className="w-10 h-10" />
                <h3 className="text-2xl font-bold">تحليل ملف المادة</h3>
              </div>
              <p className="text-slate-600 dark:text-slate-300 mb-8 leading-relaxed">
                سيقوم التطبيق بتحليل ملف <span className="font-bold text-slate-900 dark:text-white">"{pendingFile.file.name}"</span> لاستخراج المواضيع وتلخيصها. قد تستغرق هذه العملية بضع ثوانٍ. هل أنت مستعد؟
              </p>
              <div className="flex gap-4">
                <button 
                  type="button"
                  onClick={executeFileExtraction}
                  disabled={isExtracting !== null}
                  className="flex-1 py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-500/20 active:scale-95 flex items-center justify-center gap-2 disabled:opacity-70"
                >
                  {isExtracting ? <Loader2 className="w-5 h-5 animate-spin" /> : 'بدء التحليل'}
                </button>
                <button 
                  type="button"
                  onClick={() => setPendingFile(null)}
                  disabled={isExtracting !== null}
                  className="flex-1 py-4 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-2xl font-bold hover:bg-slate-200 dark:hover:bg-slate-600 transition-all active:scale-95 disabled:opacity-50"
                >
                  إلغاء
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Navigation */}
      <nav className="lg:hidden fixed bottom-6 left-6 right-6 h-20 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl rounded-[2.5rem] border border-white/20 dark:border-white/5 shadow-2xl flex items-center justify-around px-4 z-[100]">
        {[
          { id: 'dashboard', icon: LayoutDashboard },
          { id: 'subjects', icon: BookOpen },
          { id: 'schedule', icon: Calendar },
          { id: 'planner', icon: Sparkles },
          { id: 'notifications', icon: Bell },
        ].map(item => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id as any)}
            className={`w-14 h-14 rounded-2xl flex items-center justify-center transition-all relative ${
              activeTab === item.id 
                ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/30 -translate-y-4' 
                : 'text-slate-400'
            }`}
          >
            <item.icon size={activeTab === item.id ? 24 : 22} />
            {item.id === 'notifications' && notifications.some(n => !n.read) && (
              <span className="absolute top-3 right-3 w-2 h-2 bg-rose-500 rounded-full border-2 border-white dark:border-slate-900" />
            )}
          </button>
        ))}
      </nav>

      <input type="file" ref={fileInputRef} className="hidden" accept=".pdf,.txt,.docx,image/*" onChange={handleFileUpload} />

      {/* Insights Overlay */}
      <AnimatePresence>
        {selectedTopicInsight && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/40 backdrop-blur-md"
            onClick={() => setSelectedTopicInsight(null)}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="glass-card w-full max-w-2xl rounded-[3rem] border-none shadow-2xl relative overflow-hidden text-right"
              onClick={e => e.stopPropagation()}
            >
              <div className="bg-indigo-600 p-10 text-white relative flex items-center justify-between">
                <div className="flex items-center gap-5 relative z-10">
                  <div className="w-14 h-14 bg-white/20 rounded-2xl flex items-center justify-center backdrop-blur-md ring-1 ring-white/30 shadow-lg">
                    <Brain size={28} />
                  </div>
                  <div>
                    <h3 className="font-bold text-2xl tracking-tight">{selectedTopicInsight.topic.title}</h3>
                    <p className="text-indigo-100/70 text-[10px] font-black uppercase tracking-widest mt-1">تلميحات الذكاء الاصطناعي</p>
                  </div>
                </div>
                <button onClick={() => setSelectedTopicInsight(null)} className="relative z-10 p-3 hover:bg-white/20 rounded-[1.25rem] transition-all">
                  <X size={28} />
                </button>
              </div>

              <div className="p-10 space-y-10 max-h-[65vh] overflow-y-auto custom-scrollbar">
                <section className="space-y-4 text-right">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">الملخص الاستراتيجي</h4>
                  <div className="p-6 bg-indigo-50/30 dark:bg-indigo-500/5 rounded-[2rem] border border-indigo-100 dark:border-indigo-500/10">
                    <p className="text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
                      {selectedTopicInsight.insight.summary}
                    </p>
                  </div>
                </section>

                <section className="space-y-6 text-right">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">أهم النقاط للمراجعة</h4>
                  <div className="space-y-4">
                    {selectedTopicInsight.insight.keyPoints.map((point, index) => (
                      <motion.div 
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.1 }}
                        key={index} 
                        className="flex gap-5 p-5 glass-card border-none hover:bg-slate-50 dark:hover:bg-white/5 rounded-[1.75rem] transition-colors group"
                      >
                        <div className="w-8 h-8 bg-indigo-600 text-white text-xs font-black flex items-center justify-center rounded-xl flex-shrink-0 shadow-lg shadow-indigo-500/20 group-hover:scale-110 transition-transform">
                          {index + 1}
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 font-bold leading-relaxed">{point}</p>
                      </motion.div>
                    ))}
                  </div>
                </section>

                <div className="pt-10 border-t border-slate-100 dark:border-white/5 flex flex-col sm:flex-row items-center justify-between gap-6">
                  <div className="space-y-1 text-center sm:text-right">
                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">توسيع المعرفة</h4>
                    <p className="text-lg font-bold text-slate-900 dark:text-white">شاهد شرحاً مرئياً مفصلاً</p>
                  </div>
                  <a 
                    href={`https://www.youtube.com/results?search_query=${encodeURIComponent(selectedTopicInsight.insight.recommendedVideoSearch)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 bg-rose-600 text-white px-8 py-5 rounded-[1.75rem] font-bold shadow-xl shadow-rose-500/20 hover:scale-105 active:scale-95 transition-all w-full sm:w-auto justify-center"
                  >
                    <Youtube size={22} />
                    شاهد على يوتيوب
                  </a>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Summary Modal */}
      <AnimatePresence>
        {selectedQuickSummary && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-slate-950/40 backdrop-blur-md"
            onClick={() => setSelectedQuickSummary(null)}
          >
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 15 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 15 }}
              className="glass-card w-full max-w-lg rounded-[3rem] border-none shadow-2xl relative overflow-hidden text-right"
              onClick={e => e.stopPropagation()}
            >
              <div className="bg-indigo-600 p-8 text-white flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center backdrop-blur-md ring-1 ring-white/30">
                    <FileText size={20} />
                  </div>
                  <h3 className="font-bold text-xl tracking-tight">ملخص: {selectedQuickSummary.title}</h3>
                </div>
                <button onClick={() => setSelectedQuickSummary(null)} className="p-2 hover:bg-white/20 rounded-xl transition-all">
                  <X size={24} />
                </button>
              </div>
              <div className="p-10 space-y-8">
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed font-bold text-lg">
                  {selectedQuickSummary.summary}
                </p>
                <button 
                  onClick={() => setSelectedQuickSummary(null)}
                  className="w-full py-5 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 transition-all shadow-xl shadow-indigo-500/20 active:scale-95 transition-all"
                >
                  فهمت، استكمال الدراسى
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global Loading Overlay */}
      <AnimatePresence>
        {isFetchingInsight && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[250] bg-slate-950/40 backdrop-blur-md flex items-center justify-center"
          >
            <div className="glass-card p-12 rounded-[2.5rem] border-none shadow-2xl flex flex-col items-center gap-6 text-center">
              <div className="w-20 h-20 bg-indigo-600 rounded-[1.75rem] flex items-center justify-center shadow-xl shadow-indigo-500/20">
                <Loader2 size={40} className="text-white animate-spin" />
              </div>
              <div>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">جاري التحليل الذكي</p>
                <p className="text-slate-500 dark:text-slate-400 font-medium mt-2">نحن الآن نستخلص أسرار المادة لك...</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
