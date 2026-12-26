import type { ComponentProps } from "react";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export function RoleSelect(props: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect name="role" {...props}>
      <NativeSelectOption value="admin">Admin</NativeSelectOption>
      <NativeSelectOption value="member">Member</NativeSelectOption>
      <NativeSelectOption value="viewer">Viewer</NativeSelectOption>
    </NativeSelect>
  );
}
