import { Avatar, Menu, Text, UnstyledButton } from "@mantine/core";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { authClient } from "#/lib/auth-client";

/** Avatar in the header → who's signed in + Log out. */
export function UserMenu() {
  const router = useRouter();
  // From the _authed layout's beforeLoad (getViewer).
  const { user } = useRouteContext({ from: "/_authed" });

  async function logOut() {
    await authClient.signOut(); // clears the session cookie
    await router.navigate({ to: "/login", replace: true });
    // Drop cached loader data from the signed-in pages.
    await router.invalidate();
  }

  return (
    <Menu position="bottom-end" width={220} withArrow>
      <Menu.Target>
        <UnstyledButton aria-label="Account">
          <Avatar name={user.name} color="initials" size="md" />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>
          <Text size="sm" fw={500} c="var(--mantine-color-text)" truncate>
            {user.name}
          </Text>
          <Text size="xs" truncate>
            {user.email}
          </Text>
        </Menu.Label>
        <Menu.Divider />
        <Menu.Item leftSection={<LogOut size={16} />} onClick={logOut}>
          Log out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
