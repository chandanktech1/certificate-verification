import api from "@/lib/axios";

interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type UserResponse = any;

export const getAllStudents = async () => {
  const { data } = await api.get<ApiResponse<UserResponse[]>>("/api/users");
  return data.data;
};

export const getAllFaculty = async () => {
  const { data } = await api.get<ApiResponse<UserResponse[]>>("/api/users/faculty");
  return data.data;
};

export const createUser = async (formData: FormData) => {
  const { data } = await api.post<ApiResponse<UserResponse>>("/api/users", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data.data;
};

export const updateUser = async (id: string, formData: FormData) => {
  const { data } = await api.patch<ApiResponse<UserResponse>>(`/api/users/${id}`, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data.data;
};

export const getMyProfile = async () => {
  const { data } = await api.get<ApiResponse<UserResponse>>("/api/users/me");
  return data.data;
};

export const updateMyProfile = async (formData: FormData) => {
  const { data } = await api.patch<ApiResponse<UserResponse>>("/api/users/me", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data.data;
};

export interface BulkCreateResult {
  total: number;
  created: number;
  skipped: number;
  failed: number;
  details: {
    created: { row: number; email: string; name: string }[];
    skipped: { row: number; email: string; reason: string }[];
    failed: { row: number; email: string; reason: string }[];
  };
}

export const bulkCreateUsers = async (file: File, departmentId?: string) => {
  const fd = new FormData();
  fd.append("file", file);
  if (departmentId) fd.append("departmentId", departmentId);
  const { data } = await api.post<ApiResponse<BulkCreateResult>>("/api/users/bulk", fd, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data.data;
};
