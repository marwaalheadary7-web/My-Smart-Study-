import { GoogleGenAI, Type } from "@google/genai";
import { Session, TopicInsight } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

export async function generateStudyPlan(
  subjects: string[],
  daysPerWeek: number,
  hoursPerDay: number
): Promise<Session[]> {
  const prompt = `
    أنت خبير في التخطيط الدراسي بأسلوب الأنظمة التعليمية اليابانية الصارمة والفعالة (مثل منهج Jukus و Kaizen). 
    قم بإنشاء جدول دراسي متوازن للمواد التالية: ${subjects.join(", ")}.

    فلسفة التخطيط الياباني المطلوب تطبيقها:
    1. الانضباط والصباح الباكر: ابدأ الجلسات الأولى في الصباح الباكر (مثلاً 6:00 أو 7:00 صباحاً).
    2. قاعدة 50/10: فترات تركيز عميق لمدة 50 دقيقة تليها 10 دقائق راحة.
    3. التدرج (Kaizen): ابدأ بمواد تحتاج تركيزاً عالياً في الصباح، ومواد أخف في المساء.
    4. جلسات المراجعة (Hansei): خصص آخر 30 دقيقة من اليوم للمراجعة السريعة لما تم إنجازه.
    5. التوازن: وزع المواد بشكل عادل بحيث لا تمل من مادة واحدة طوال اليوم.

    الشروط التقنية:
    - الدراسة ${daysPerWeek} أيام في الأسبوع.
    - ${hoursPerDay} ساعات في اليوم (شاملة فترات الراحة القصيرة).
    - أيام الأسبوع المتاحة للجدول (باللغة الإنجليزية للمفاتيح): Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              subjectId: { type: Type.STRING, description: "اسم المادة كما ورد في قائمة المدخلات" },
              day: { type: Type.STRING, description: "اليوم بالإنجليزية (e.g., Monday)" },
              startTime: { type: Type.STRING, description: "وقت البدء بتنسيق HH:mm" },
              endTime: { type: Type.STRING, description: "وقت الانتهاء بتنسيق HH:mm" },
            },
            required: ["id", "subjectId", "day", "startTime", "endTime"],
          },
        },
      },
    });

    return JSON.parse(response.text || "[]");
  } catch (error) {
    console.error("Error generating study plan:", error);
    return [];
  }
}

export async function getTopicInsights(topicTitle: string, subjectName: string, fileContext?: string): Promise<TopicInsight | null> {
  const prompt = `
    أنت معلم خبير. قدم ملخصاً موجزاً ومفيداً لموضوع "${topicTitle}" في مادة "${subjectName}".
    ${fileContext ? `سياق إضافي من الملف المرفق: "${fileContext}"` : ""}
    المطلوب:
    1. ملخص بسيط (3-4 جمل).
    2. قائمة بأهم 3 نقاط يجب التركيز عليها.
    3. جملة بحث مقترحة لليوتيوب للعثور على أفضل شرح لهذا الموضوع (باللغة العربية).

    يجب أن يكون الرد بتنسيق JSON حصراً.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendedVideoSearch: { type: Type.STRING },
          },
          required: ["summary", "keyPoints", "recommendedVideoSearch"],
        },
      },
    });

    return JSON.parse(response.text || "{}") as TopicInsight;
  } catch (error) {
    console.error("Error getting topic insights:", error);
    return null;
  }
}

export async function extractTopicsFromFile(base64Data: string, mimeType: string): Promise<{title: string, summary: string}[]> {
  const prompt = `
    أنت خبير تعليمي. قم بقراءة الملف المرفق واستخراج قائمة بالمواضيع الدراسية الموجودة فيه.
    لكل موضوع، قم باستخراج عنوان قصير وواضح، وقم بكتابة ملخص موجز جداً (فقرة واحدة) يغطي أهم النقاط المذكورة في الملف حول هذا الموضوع تحديداً.
    تأكد أن الملخص مستمد بالكامل من محتوى الملف المرفق.
  `;

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: {
        parts: [
          {
            inlineData: {
              data: base64Data,
              mimeType: mimeType
            }
          },
          { text: prompt }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: { 
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              summary: { type: Type.STRING }
            },
            required: ["title", "summary"]
          }
        }
      }
    });

    return JSON.parse(response.text || "[]");
  } catch (error) {
    console.error("Error extracting topics from file:", error);
    return [];
  }
}
