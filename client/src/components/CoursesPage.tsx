import { useEffect, useState } from "react";

const VITE_API_URL = import.meta.env.VITE_API_URL ?? "";

interface Course {
  id: string;
  title: string;
  code: string;
  department: string;
}

interface CoursesResponse {
  data?: Course[];
}

const CoursesPage = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Course[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function getCourses(): Promise<void> {
      try {
        setLoading(true);
        setError(null);

        const res = await fetch(`${VITE_API_URL}/api/courses`, {
          method: "GET",
        });

        if (!res.ok) {
          throw new Error(`Fetching failed (HTTP ${res.status})`);
        }

        const courseData = (await res.json()) as CoursesResponse;

        if (!cancelled) {
          setData(courseData.data ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          const message =
            err instanceof Error ? err.message : "Something went wrong";
          setError(message || "Something went wrong");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    getCourses();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <p>Loading...</p>;
  if (error) return <p>Error: {error}</p>;
  if (data.length === 0) return <p>No course Found !</p>;

  return (
    <div>
      {data.map((course) => (
        <div key={course.id}>
          <p>
            {course.title} : {course.code}
          </p>
        </div>
      ))}
    </div>
  );
};

export default CoursesPage;
